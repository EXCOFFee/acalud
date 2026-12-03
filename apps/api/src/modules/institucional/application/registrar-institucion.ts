// CuitDuplicado y EmailInstitucionalDuplicado los levanta el adapter al traducir el 23505 de
// PostgreSQL: la unicidad la garantiza la base, no una consulta previa (que sería carrera).
import { normalizarCuit } from '../domain/cuit';
import { CuentaSinVerificar, NivelNoHabilitadoB2B } from '../domain/errores';
import type {
  DomicilioInstitucion,
  TipoGestion,
  UnidadDeTrabajoInstitucional,
} from '../domain/ports/institucion.repository';

export interface RegistrarInstitucionInput {
  encargadoId: string;
  /** CU-01 RN-01.4: solo una cuenta verificada registra instituciones. */
  cuentaVerificada: boolean;
  nombreLegal: string;
  /** Ya validado (formato + dígito verificador) por el borde HTTP. */
  identificadorTributario: string;
  tipoGestion: TipoGestion;
  /** Nombres de nivel (ej. "Primaria"), al menos uno. */
  niveles: string[];
  domicilio: DomicilioInstitucion;
  emailInstitucional: string;
  telefono?: string | null;
  entidadFacturacion?: string | null;
}

export interface InstitucionRegistrada {
  institucion_id: string;
}

/**
 * CU-16 (v2) · Registrar Institución Educativa.
 *
 * Todo en UNA transacción (paso 8): institución, niveles, membresía del encargado, plantilla base
 * del PI (decisión V9) y auditoría son un solo hecho; si algo falla no queda nada a medias.
 * RN-16.2: el usuario puede ya pertenecer a otras instituciones — no se lo rechaza.
 */
export class RegistrarInstitucion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: RegistrarInstitucionInput): Promise<InstitucionRegistrada> {
    if (!input.cuentaVerificada) throw new CuentaSinVerificar();

    // El mismo CUIT con o sin guiones es el mismo CUIT: se guarda normalizado (RN-16.1).
    const cuit = normalizarCuit(input.identificadorTributario);
    const email = input.emailInstitucional.trim().toLowerCase();
    // Niveles repetidos en la solicitud no son un error: se cuentan una vez.
    const nombresNivel = [...new Set(input.niveles.map((n) => n.trim()))];

    return this.uow.transaccion(async (repos) => {
      // Paso 7 / A7 / RN-08: cada nivel debe existir y estar habilitado para B2B.
      const nivelesIds: string[] = [];
      for (const nombre of nombresNivel) {
        const id = await repos.instituciones.buscarNivelPorNombre(nombre);
        if (id === null) throw new NivelNoHabilitadoB2B();
        nivelesIds.push(id);
      }

      const institucionId = await repos.instituciones.crear({
        nombreLegal: input.nombreLegal.trim(),
        identificadorTributario: cuit,
        emailInstitucional: email,
        domicilio: input.domicilio,
        tipoGestion: input.tipoGestion,
        nivelesIds,
        telefono: input.telefono?.trim() || null,
        entidadFacturacion: input.entidadFacturacion?.trim() || null,
      });

      await repos.instituciones.asociarNiveles(institucionId, nivelesIds);
      const miembroId = await repos.instituciones.vincularEncargado(institucionId, input.encargadoId);
      await repos.instituciones.crearPlantillaPiBase(institucionId, miembroId);

      // Paso 8: module = 'b2b', entity_name = 'institutions', action = 'institution_registered'.
      await repos.auditoria.registrar({
        tipo: 'institution_registered',
        modulo: 'b2b',
        sujetoTipo: 'institutions',
        sujetoId: institucionId,
        actorId: input.encargadoId,
      });

      return { institucion_id: institucionId };
    });
  }
}
