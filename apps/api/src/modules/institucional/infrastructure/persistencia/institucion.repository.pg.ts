import type { PoolClient } from 'pg';
import { CuitDuplicado, EmailInstitucionalDuplicado, NivelNoHabilitadoB2B } from '../../domain/errores';
import type {
  AuditoriaInstitucional,
  DatosFacturacionEnvio,
  DatosNuevaInstitucion,
  InstitucionRepository,
  MembresiaPropia,
} from '../../domain/ports/institucion.repository';

const PG_VIOLACION_UNICIDAD = '23505';
const PG_VIOLACION_CHECK = '23514'; // RAISE del trigger RN-08 (migración 0025)
// Nombres exactos de las restricciones (migraciones 0014/0015). Comparación por igualdad, no por
// subcadena: un renombre tiene que romper acá y no degradar un 409 a 500 en silencio.
// Sobre `tax_id` hay DOS índices únicos: el total que exige CU-23 RN-001 y el parcial que
// heredamos de la v1 (sólo entre instituciones activas). Cuál de los dos salta no está definido,
// así que se contemplan ambos. El parcial es redundante y está propuesto para retiro (matriz §8).
const UQ_CUIT = ['institutions_tax_id_uq', 'uq_institutions_tax_id_active'];
const UQ_EMAIL = 'institutions_email_key';

export class InstitucionRepositoryPg implements InstitucionRepository {
  constructor(private readonly client: PoolClient) {}

  async estaVinculado(usuarioId: string): Promise<boolean> {
    const r = await this.client.query(
      `SELECT 1 FROM institution_members WHERE user_id = $1 AND status = 'active' LIMIT 1`,
      [usuarioId],
    );
    return r.rowCount !== null && r.rowCount > 0;
  }

  async buscarPropia(usuarioId: string): Promise<MembresiaPropia | null> {
    const r = await this.client.query<{ institution_id: string; is_admin: boolean }>(
      // Solo membresías activas: una invitación sin aceptar (CU-21 A3) no da acceso.
      // RN-16.2: puede haber varias; la más reciente, hasta que exista el selector de contexto.
      `SELECT institution_id, (role = 'encargado') AS is_admin FROM institution_members
        WHERE user_id = $1 AND status = 'active'
        ORDER BY joined_at DESC NULLS LAST, invited_at DESC
        LIMIT 1`,
      [usuarioId],
    );
    const fila = r.rows[0];
    return fila ? { institucionId: fila.institution_id, esEncargado: fila.is_admin } : null;
  }

  /** CU-32 paso 12: nombre de la institución para el encabezado/nombre del archivo exportado. */
  async buscarNombre(institucionId: string): Promise<string | null> {
    const r = await this.client.query<{ legal_name: string }>(
      `SELECT legal_name FROM institutions WHERE id = $1`,
      [institucionId],
    );
    return r.rows[0]?.legal_name ?? null;
  }

  /** CU-24: domicilio + razón social/CUIT para precargar el checkout institucional. */
  async buscarDatosFacturacionEnvio(institucionId: string): Promise<DatosFacturacionEnvio | null> {
    const r = await this.client.query<{
      legal_name: string;
      tax_id: string;
      street: string | null;
      number: string | null;
      city: string | null;
      province: string | null;
      postal_code: string | null;
    }>(
      `SELECT legal_name, tax_id, street, number, city, province, postal_code
         FROM institutions WHERE id = $1`,
      [institucionId],
    );
    const fila = r.rows[0];
    if (!fila) return null;
    return {
      nombreLegal: fila.legal_name,
      identificadorTributario: fila.tax_id,
      // Las 5 columnas viajan juntas: `street` es la única que se chequea porque A10 (institución
      // sin dirección de envío configurada) es alcanzable de verdad (columnas nullable).
      domicilio:
        fila.street !== null
          ? {
              calle: fila.street,
              numero: fila.number ?? '',
              localidad: fila.city ?? '',
              provincia: fila.province ?? '',
              codigoPostal: fila.postal_code ?? '',
            }
          : null,
    };
  }

  async buscarNivelPorNombre(nombre: string): Promise<string | null> {
    const r = await this.client.query<{ id: string }>(
      // RN-08 (v2): una institución solo se registra con niveles habilitados para ludotecas B2B
      // (Superior / Adultos existe solo para el catálogo B2C, migración 0022).
      `SELECT id FROM levels WHERE lower(name) = lower($1) AND allowed_in_b2b`,
      [nombre],
    );
    return r.rows[0]?.id ?? null;
  }

  async crear(datos: DatosNuevaInstitucion): Promise<string> {
    try {
      const r = await this.client.query<{ id: string }>(
        // level_id (columna v1) recibe el primer nivel para que el código v1 que lo lee siga
        // funcionando; la fuente de verdad v2 es institution_levels.
        `INSERT INTO institutions
           (legal_name, tax_id, email, street, number, city, province, postal_code,
            phone, management_type, billing_entity_name, level_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id`,
        [
          datos.nombreLegal,
          datos.identificadorTributario,
          datos.emailInstitucional,
          datos.domicilio.calle,
          datos.domicilio.numero,
          datos.domicilio.localidad,
          datos.domicilio.provincia,
          datos.domicilio.codigoPostal,
          datos.telefono,
          datos.tipoGestion,
          datos.entidadFacturacion,
          datos.nivelesIds[0] ?? null,
        ],
      );
      return r.rows[0]!.id;
    } catch (e) {
      const err = e as { code?: string; constraint?: string };
      if (err.code === PG_VIOLACION_UNICIDAD) {
        if (err.constraint !== undefined && UQ_CUIT.includes(err.constraint)) {
          throw new CuitDuplicado(); // CU-16 A5
        }
        if (err.constraint === UQ_EMAIL) throw new EmailInstitucionalDuplicado(); // CU-16 A6
      }
      throw e;
    }
  }

  async asociarNiveles(institucionId: string, nivelesIds: string[]): Promise<void> {
    try {
      await this.client.query(
        `INSERT INTO institution_levels (institution_id, level_id)
         SELECT $1, unnest($2::uuid[])`,
        [institucionId, nivelesIds],
      );
    } catch (e) {
      // Defensa en profundidad: aunque el caso de uso ya filtró, el trigger RN-08 decide.
      if ((e as { code?: string }).code === PG_VIOLACION_CHECK) throw new NivelNoHabilitadoB2B(); // A7
      throw e;
    }
  }

  async vincularEncargado(institucionId: string, usuarioId: string): Promise<string> {
    // RN-16.2: sin chequeo de "ya vinculado" — el usuario puede ser encargado de varias escuelas.
    const r = await this.client.query<{ id: string }>(
      `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at)
       VALUES ($1, $2, (SELECT email FROM users WHERE id = $2), 'encargado', 'active', now())
       RETURNING id`,
      [institucionId, usuarioId],
    );
    return r.rows[0]!.id;
  }

  async crearPlantillaPiBase(institucionId: string, miembroId: string): Promise<void> {
    // Decisión V9: el mismo título que CU-26 A2 usa para la plantilla automática.
    await this.client.query(
      `INSERT INTO pi_form_templates (institution_id, version_number, title, is_active, created_by_member_id)
       VALUES ($1, 1, 'Seguimiento Estándar Acalud', true, $2)`,
      [institucionId, miembroId],
    );
  }
}

/** Auditoría del BC Institucional sobre `audit_log` (RNF-SIS-016, CU-23 RNF-011). */
export class AuditoriaInstitucionalPg implements AuditoriaInstitucional {
  constructor(private readonly client: PoolClient) {}

  async registrar(evento: {
    tipo: string;
    sujetoId: string;
    actorId: string | null;
    sujetoTipo?: string;
    modulo?: 'auth' | 'b2c' | 'b2b' | 'backoffice';
    datos?: Record<string, unknown>;
  }): Promise<void> {
    await this.client.query(
      `INSERT INTO audit_log (action, entity_type, entity_id, actor_user_id, new_values, module)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [
        evento.tipo,
        evento.sujetoTipo ?? 'institution',
        evento.sujetoId,
        evento.actorId,
        JSON.stringify(evento.datos ?? {}),
        evento.modulo ?? null,
      ],
    );
  }
}
