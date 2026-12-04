import type { PoolClient } from 'pg';
import type { CampoSesion } from '../../domain/sesion-aulica';
import type {
  DetalleMiSesion,
  FiltroMisSesiones,
  HistorialMisSesiones,
  PlantillaSesion,
  PrestamoDelDocente,
  PrestamoParaSesion,
  SesionesAulicasRepository,
} from '../../domain/ports/sesiones-aulicas.repository';
import type { EstadoSuscripcion } from '../../domain/ports/suscripcion.repository';
import type { TipoCampoPi } from '../../domain/ports/cuestionario-pi.repository';

const FECHA_AR = (col: string) => `to_char((${col} AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, 'YYYY-MM-DD')`;

export class SesionesAulicasRepositoryPg implements SesionesAulicasRepository {
  constructor(private readonly client: PoolClient) {}

  async historial(miembroId: string, f: FiltroMisSesiones): Promise<HistorialMisSesiones> {
    // Mismo WHERE para el resumen y la página (paso 4: las tarjetas se recalculan con los filtros).
    const where = `gs.teacher_member_id = $1
         AND ($2::date IS NULL OR gs.session_date >= $2)
         AND ($3::date IS NULL OR gs.session_date <= $3)
         AND ($4::uuid IS NULL OR gs.product_id = $4)
         AND ($5::text IS NULL OR gs.course_group ILIKE '%' || $5 || '%')`;
    const params = [miembroId, f.desde, f.hasta, f.productoId, f.curso];
    const res = await this.client.query<{ total: number; juegos: number; promedio: string | null }>(
      `SELECT count(*)::int AS total, count(DISTINCT gs.product_id)::int AS juegos, round(avg(gs.general_satisfaction), 2) AS promedio
         FROM game_sessions gs WHERE ${where}`,
      params,
    );
    const filas = await this.client.query<{
      id: string;
      fecha: string;
      product_id: string;
      name: string;
      course_group: string;
      student_count: number;
      duration_minutes: number;
      general_satisfaction: number;
      version_number: number;
    }>(
      `SELECT gs.id, to_char(gs.session_date, 'YYYY-MM-DD') AS fecha, gs.product_id, p.name, gs.course_group, gs.student_count,
              gs.duration_minutes, gs.general_satisfaction, t.version_number
         FROM game_sessions gs
         JOIN products p ON p.id = gs.product_id
         JOIN pi_form_templates t ON t.id = gs.template_id
        WHERE ${where}
        ORDER BY gs.session_date DESC, gs.created_at DESC
        LIMIT $6 OFFSET $7`,
      [...params, f.limite, (f.pagina - 1) * f.limite],
    );
    const r = res.rows[0]!;
    return {
      resumen: { total: r.total, juegos: r.juegos, satisfaccionPromedio: r.promedio === null ? null : Number(r.promedio) },
      items: filas.rows.map((x) => ({
        id: x.id,
        fecha: x.fecha,
        productoId: x.product_id,
        titulo: x.name,
        curso: x.course_group,
        alumnos: x.student_count,
        duracion: x.duration_minutes,
        satisfaccion: x.general_satisfaction,
        version: x.version_number,
      })),
    };
  }

  async juegosDeMisSesiones(miembroId: string): Promise<{ id: string; titulo: string }[]> {
    const r = await this.client.query<{ id: string; name: string }>(
      `SELECT DISTINCT p.id, p.name FROM game_sessions gs JOIN products p ON p.id = gs.product_id WHERE gs.teacher_member_id = $1 ORDER BY p.name`,
      [miembroId],
    );
    return r.rows.map((x) => ({ id: x.id, titulo: x.name }));
  }

  async detalle(sesionId: string): Promise<DetalleMiSesion | null> {
    const r = await this.client.query<{
      id: string;
      institution_id: string;
      teacher_member_id: string;
      fecha: string;
      name: string;
      course_group: string;
      student_count: number;
      duration_minutes: number;
      general_satisfaction: number;
      asset_code: string;
      loaned_at: Date;
      returned_at: Date | null;
      return_condition: 'intact' | 'incomplete' | 'damaged' | null;
      template_id: string;
      title: string;
      version_number: number;
    }>(
      `SELECT gs.id, t.institution_id, gs.teacher_member_id, to_char(gs.session_date, 'YYYY-MM-DD') AS fecha, p.name, gs.course_group,
              gs.student_count, gs.duration_minutes, gs.general_satisfaction, pc.asset_code, l.loaned_at, l.returned_at, l.return_condition,
              gs.template_id, t.title, t.version_number
         FROM game_sessions gs
         JOIN products p ON p.id = gs.product_id
         JOIN physical_loans l ON l.id = gs.physical_loan_id
         JOIN physical_copies pc ON pc.id = l.physical_copy_id
         JOIN pi_form_templates t ON t.id = gs.template_id
        WHERE gs.id = $1`,
      [sesionId],
    );
    const s = r.rows[0];
    if (s === undefined) return null;
    // RN-05: los campos de la versión con la que se cargó, con su respuesta (o null si quedó sin responder).
    const resp = await this.client.query<{
      label: string;
      field_type: TipoCampoPi;
      options_json: string[] | null;
      value_text: string | null;
      value_number: string | null;
      value_boolean: boolean | null;
      value_json: string[] | null;
    }>(
      `SELECT f.label, f.field_type, f.options_json, a.value_text, a.value_number, a.value_boolean, a.value_json
         FROM pi_form_fields f
         LEFT JOIN session_field_answers a ON a.field_id = f.id AND a.session_id = $1
        WHERE f.template_id = $2
        ORDER BY f.display_order, f.field_key`,
      [sesionId, s.template_id],
    );
    return {
      id: s.id,
      institucionId: s.institution_id,
      docenteMiembroId: s.teacher_member_id,
      fecha: s.fecha,
      titulo: s.name,
      curso: s.course_group,
      alumnos: s.student_count,
      duracion: s.duration_minutes,
      satisfaccion: s.general_satisfaction,
      prestamo: { codigo: s.asset_code, desde: s.loaned_at, devueltoEn: s.returned_at, condicionDevolucion: s.return_condition },
      plantilla: { titulo: s.title, version: s.version_number },
      respuestas: resp.rows.map((a) => ({
        etiqueta: a.label,
        tipo: a.field_type,
        opciones: a.options_json,
        valor: a.value_number !== null ? Number(a.value_number) : a.value_boolean !== null ? a.value_boolean : a.value_json !== null ? a.value_json : a.value_text,
      })),
    };
  }

  async prestamosDelDocente(miembroId: string): Promise<PrestamoDelDocente[]> {
    const r = await this.client.query<{
      id: string;
      name: string;
      asset_code: string;
      course_group: string;
      loaned_at: Date;
      returned_at: Date | null;
      status: EstadoSuscripcion;
      sesiones: number;
    }>(
      `SELECT l.id, p.name, pc.asset_code, l.course_group, l.loaned_at, l.returned_at, s.status,
              (SELECT count(*)::int FROM game_sessions gs WHERE gs.physical_loan_id = l.id) AS sesiones
         FROM physical_loans l
         JOIN subscriptions s ON s.id = l.subscription_id
         JOIN physical_copies pc ON pc.id = l.physical_copy_id
         JOIN products p ON p.id = pc.product_id
        WHERE l.teacher_member_id = $1
          AND (l.returned_at IS NULL OR l.returned_at >= now() - interval '60 days')
        ORDER BY (l.returned_at IS NULL) DESC, COALESCE(l.returned_at, l.loaned_at) DESC
        LIMIT 200`,
      [miembroId],
    );
    return r.rows.map((f) => ({
      id: f.id,
      titulo: f.name,
      codigo: f.asset_code,
      curso: f.course_group,
      desde: f.loaned_at,
      devueltoEn: f.returned_at,
      estadoSuscripcion: f.status,
      sesiones: f.sesiones,
    }));
  }

  async tienePrestamos(miembroId: string): Promise<boolean> {
    const r = await this.client.query(`SELECT 1 FROM physical_loans WHERE teacher_member_id = $1 LIMIT 1`, [miembroId]);
    return r.rows.length > 0;
  }

  private async campos(plantillaId: string): Promise<CampoSesion[]> {
    const r = await this.client.query<{ id: string; label: string; field_type: TipoCampoPi; options_json: string[] | null; is_required: boolean }>(
      `SELECT id, label, field_type, options_json, is_required FROM pi_form_fields WHERE template_id = $1 ORDER BY display_order, field_key`,
      [plantillaId],
    );
    return r.rows.map((f) => ({ id: f.id, etiqueta: f.label, tipo: f.field_type, opciones: f.options_json, obligatorio: f.is_required }));
  }

  private async plantilla(where: string, params: unknown[]): Promise<PlantillaSesion | null> {
    const r = await this.client.query<{ id: string; version_number: number; title: string; is_active: boolean }>(
      `SELECT id, version_number, title, is_active FROM pi_form_templates WHERE ${where}`,
      params,
    );
    const f = r.rows[0];
    return f ? { id: f.id, version: f.version_number, titulo: f.title, activa: f.is_active, campos: await this.campos(f.id) } : null;
  }

  plantillaActiva(institucionId: string): Promise<PlantillaSesion | null> {
    return this.plantilla('institution_id = $1 AND is_active', [institucionId]);
  }

  plantillaDeInstitucion(plantillaId: string, institucionId: string): Promise<PlantillaSesion | null> {
    return this.plantilla('id = $1 AND institution_id = $2', [plantillaId, institucionId]);
  }

  async crearPlantillaBase(institucionId: string, miembroId: string): Promise<void> {
    // La fila de la escuela serializa con CU-25; si otra carga la creó antes, no hace nada.
    await this.client.query(`SELECT 1 FROM institutions WHERE id = $1 FOR UPDATE`, [institucionId]);
    await this.client.query(
      `INSERT INTO pi_form_templates (institution_id, version_number, title, is_active, created_by_member_id)
       SELECT $1, 1, 'Seguimiento Estándar Acalud', true, $2
        WHERE NOT EXISTS (SELECT 1 FROM pi_form_templates WHERE institution_id = $1)`,
      [institucionId, miembroId],
    );
  }

  async prestamo(id: string): Promise<PrestamoParaSesion | null> {
    const r = await this.client.query<{
      id: string;
      institution_id: string;
      teacher_member_id: string;
      subscription_id: string;
      status: EstadoSuscripcion;
      product_id: string;
      retiro: string;
    }>(
      `SELECT l.id, s.institution_id, l.teacher_member_id, l.subscription_id, s.status, pc.product_id, ${FECHA_AR('l.loaned_at')} AS retiro
         FROM physical_loans l
         JOIN subscriptions s ON s.id = l.subscription_id
         JOIN physical_copies pc ON pc.id = l.physical_copy_id
        WHERE l.id = $1`,
      [id],
    );
    const f = r.rows[0];
    return f
      ? {
          id: f.id,
          institucionId: f.institution_id,
          docenteMiembroId: f.teacher_member_id,
          suscripcionId: f.subscription_id,
          estadoSuscripcion: f.status,
          productoId: f.product_id,
          retiro: f.retiro,
        }
      : null;
  }

  async porClave(miembroId: string, clave: string): Promise<{ id: string; plantillaId: string } | null> {
    const r = await this.client.query<{ id: string; template_id: string }>(
      `SELECT id, template_id FROM game_sessions WHERE teacher_member_id = $1 AND idempotency_key = $2`,
      [miembroId, clave],
    );
    const f = r.rows[0];
    return f ? { id: f.id, plantillaId: f.template_id } : null;
  }

  async registrar(s: Parameters<SesionesAulicasRepository['registrar']>[0]): Promise<string | null> {
    const r = await this.client.query<{ id: string }>(
      `INSERT INTO game_sessions (subscription_id, physical_loan_id, product_id, teacher_member_id, template_id, session_date,
                                  course_group, student_count, duration_minutes, general_satisfaction, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (teacher_member_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
       RETURNING id`,
      [s.suscripcionId, s.prestamoId, s.productoId, s.miembroId, s.plantillaId, s.fecha, s.curso, s.alumnos, s.duracion, s.satisfaccion, s.clave],
    );
    const id = r.rows[0]?.id;
    if (id === undefined) return null;
    for (const a of s.respuestas) {
      await this.client.query(
        `INSERT INTO session_field_answers (session_id, field_id, value_text, value_number, value_boolean, value_json)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [id, a.campoId, a.valorTexto, a.valorNumero, a.valorBooleano, a.valorJson === null ? null : JSON.stringify(a.valorJson)],
      );
    }
    return id;
  }
}
