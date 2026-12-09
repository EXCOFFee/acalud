import type { PoolClient } from 'pg';
import type {
  CampoDeVersion,
  DashboardPiRepository,
  FilaSesionDashboard,
  FiltroDashboard,
  GraficosDashboard,
  KpisDashboard,
  MembreteInstitucion,
  RespuestaExportable,
  RotacionEjemplar,
  SesionExportable,
  OpcionesDashboard,
  OrdenTabla,
  RespuestaDeSesion,
} from '../../domain/ports/dashboard-pi.repository';
import type { EstadoSuscripcion } from '../../domain/ports/suscripcion.repository';
import type { TipoCampoPi } from '../../domain/ports/cuestionario-pi.repository';

/**
 * RN-28.1: todo cuelga de la suscripción, que el caso de uso ya validó como de la escuela.
 * Sesiones: $1 suscripción, $2/$3 rango, $4 nivel, $5 juego, $6 docente, $7 versión del cuestionario.
 */
const SESIONES = `gs.subscription_id = $1
     AND gs.session_date BETWEEN $2::date AND $3::date
     AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM product_levels pl WHERE pl.product_id = gs.product_id AND pl.level_id = $4))
     AND ($5::uuid IS NULL OR gs.product_id = $5)
     AND ($6::uuid IS NULL OR gs.teacher_member_id = $6)
     AND ($7::uuid IS NULL OR gs.template_id = $7)`;
/** Préstamos (rotación física): mismos filtros menos la versión del cuestionario, que no aplica. */
const PRESTAMOS = `l.subscription_id = $1
     AND (l.loaned_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date BETWEEN $2::date AND $3::date
     AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM product_levels pl WHERE pl.product_id = pc.product_id AND pl.level_id = $4))
     AND ($5::uuid IS NULL OR pc.product_id = $5)
     AND ($6::uuid IS NULL OR l.teacher_member_id = $6)`;

const ps = (f: FiltroDashboard) => [f.suscripcionId, f.desde, f.hasta, f.nivelId, f.productoId, f.docenteMiembroId, f.plantillaId];
const pp = (f: FiltroDashboard) => ps(f).slice(0, 6);
const num = (v: string | null): number | null => (v === null ? null : Number(v));

const ORDEN: Record<OrdenTabla, string> = {
  fecha: 'gs.session_date',
  satisfaccion: 'gs.general_satisfaction',
  alumnos: 'gs.student_count',
  duracion: 'gs.duration_minutes',
};

export class DashboardPiRepositoryPg implements DashboardPiRepository {
  constructor(private readonly client: PoolClient) {}

  async suscripciones(institucionId: string): Promise<{ id: string; estado: EstadoSuscripcion; creada: Date }[]> {
    const r = await this.client.query<{ id: string; status: EstadoSuscripcion; created_at: Date }>(
      `SELECT id, status, created_at FROM subscriptions WHERE institution_id = $1 ORDER BY created_at DESC`,
      [institucionId],
    );
    return r.rows.map((x) => ({ id: x.id, estado: x.status, creada: x.created_at }));
  }

  async opciones(institucionId: string, suscripcionId: string): Promise<Omit<OpcionesDashboard, 'suscripciones'>> {
    // Juegos y niveles de la flota de la suscripción (asignada hoy o prestada alguna vez en ella).
    const juegosDeLaFlota = `SELECT pc.product_id FROM physical_copies pc WHERE pc.current_subscription_id = $1
                             UNION SELECT pc.product_id FROM physical_loans l JOIN physical_copies pc ON pc.id = l.physical_copy_id WHERE l.subscription_id = $1
                             UNION SELECT gs.product_id FROM game_sessions gs WHERE gs.subscription_id = $1`;
    // V108: una consulta por vez. Este repositorio trabaja sobre UNA conexión (PoolClient, dentro de la
    // transacción con RLS): ahí un Promise.all no paraleliza nada y pg@9 lo rechaza.
    const niveles = await this.client.query<{ id: string; name: string }>(
      `SELECT DISTINCT lv.id, lv.name FROM levels lv JOIN product_levels pl ON pl.level_id = lv.id WHERE pl.product_id IN (${juegosDeLaFlota}) ORDER BY lv.name`,
      [suscripcionId],
    );
    const juegos = await this.client.query<{ id: string; name: string }>(`SELECT id, name FROM products WHERE id IN (${juegosDeLaFlota}) ORDER BY lower(name)`, [suscripcionId]);
    const docentes = await this.client.query<{ id: string; nombre: string }>(
      `SELECT m.id, COALESCE(u.full_name, m.invited_email) AS nombre
         FROM institution_members m LEFT JOIN users u ON u.id = m.user_id
        WHERE m.institution_id = $1
          AND (m.status = 'active' OR EXISTS (SELECT 1 FROM game_sessions gs WHERE gs.teacher_member_id = m.id))
        ORDER BY lower(COALESCE(u.full_name, m.invited_email))`,
      [institucionId],
    );
    const plantillas = await this.client.query<{ id: string; version_number: number; title: string }>(
      `SELECT id, version_number, title FROM pi_form_templates WHERE institution_id = $1 ORDER BY version_number DESC`,
      [institucionId],
    );
    return {
      niveles: niveles.rows.map((x) => ({ id: x.id, nombre: x.name })),
      juegos: juegos.rows.map((x) => ({ id: x.id, titulo: x.name })),
      docentes: docentes.rows,
      plantillas: plantillas.rows.map((x) => ({ id: x.id, version: x.version_number, titulo: x.title })),
    };
  }

  async kpis(f: FiltroDashboard): Promise<KpisDashboard> {
    const s = await this.client.query<{ sesiones: number; alumnos: number; minutos: number; satisfaccion: string | null; docentes: number }>(
      `SELECT count(*)::int AS sesiones, COALESCE(sum(gs.student_count), 0)::int AS alumnos, COALESCE(sum(gs.duration_minutes), 0)::int AS minutos,
              round(avg(gs.general_satisfaction), 2) AS satisfaccion, count(DISTINCT gs.teacher_member_id)::int AS docentes
         FROM game_sessions gs WHERE ${SESIONES}`,
      ps(f),
    );
    const l = await this.client.query<{ prestamos: number }>(
      `SELECT count(*)::int AS prestamos FROM physical_loans l JOIN physical_copies pc ON pc.id = l.physical_copy_id WHERE ${PRESTAMOS}`,
      pp(f),
    );
    const e = await this.client.query<{ ejemplares: number }>(
      `SELECT count(*)::int AS ejemplares FROM (
         SELECT id FROM physical_copies WHERE current_subscription_id = $1
         UNION SELECT physical_copy_id FROM physical_loans WHERE subscription_id = $1) x`,
      [f.suscripcionId],
    );
    const k = s.rows[0]!;
    return {
      sesiones: k.sesiones,
      alumnos: k.alumnos,
      minutos: k.minutos,
      satisfaccionPromedio: num(k.satisfaccion),
      docentes: k.docentes,
      prestamos: l.rows[0]!.prestamos,
      ejemplares: e.rows[0]!.ejemplares,
    };
  }

  async graficos(f: FiltroDashboard): Promise<GraficosDashboard> {
    const evolucion = await this.client.query<{ mes: string; sesiones: number; prestamos: number }>(
      `WITH meses AS (
         SELECT to_char(m, 'YYYY-MM') AS mes FROM generate_series(date_trunc('month', $2::date), date_trunc('month', $3::date), interval '1 month') m),
       s AS (SELECT to_char(gs.session_date, 'YYYY-MM') AS mes, count(*)::int AS n FROM game_sessions gs WHERE ${SESIONES} GROUP BY 1),
       p AS (SELECT to_char((l.loaned_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, 'YYYY-MM') AS mes, count(*)::int AS n
               FROM physical_loans l JOIN physical_copies pc ON pc.id = l.physical_copy_id
              WHERE ${PRESTAMOS} GROUP BY 1)
       SELECT meses.mes, COALESCE(s.n, 0) AS sesiones, COALESCE(p.n, 0) AS prestamos
         FROM meses LEFT JOIN s ON s.mes = meses.mes LEFT JOIN p ON p.mes = meses.mes ORDER BY meses.mes`,
      ps(f),
    );
    const juegos = await this.client.query<{ id: string; name: string; sesiones: number; satisfaccion: string }>(
      `SELECT p.id, p.name, count(*)::int AS sesiones, round(avg(gs.general_satisfaction), 2) AS satisfaccion
         FROM game_sessions gs JOIN products p ON p.id = gs.product_id
        WHERE ${SESIONES}
        GROUP BY p.id, p.name ORDER BY sesiones DESC, satisfaccion DESC, lower(p.name) LIMIT 10`,
      ps(f),
    );
    const habilidades = await this.client.query<{ name: string; sesiones: number }>(
      `SELECT sk.name, count(*)::int AS sesiones
         FROM game_sessions gs JOIN product_soft_skills ps ON ps.product_id = gs.product_id JOIN soft_skills sk ON sk.id = ps.soft_skill_id
        WHERE ${SESIONES}
        GROUP BY sk.name ORDER BY sesiones DESC, sk.name`,
      ps(f),
    );
    // Estado sanitario: la flota asignada hoy a la suscripción; préstamos del período abiertos vs devueltos.
    const flota = await this.client.query<{ condition_status: 'intact' | 'incomplete' | 'damaged' | 'retired'; n: number }>(
      `SELECT condition_status, count(*)::int AS n FROM physical_copies WHERE current_subscription_id = $1 GROUP BY 1`,
      [f.suscripcionId],
    );
    const estado = await this.client.query<{ abiertos: number; devueltos: number }>(
      `SELECT count(*) FILTER (WHERE l.returned_at IS NULL)::int AS abiertos, count(*) FILTER (WHERE l.returned_at IS NOT NULL)::int AS devueltos
         FROM physical_loans l JOIN physical_copies pc ON pc.id = l.physical_copy_id WHERE ${PRESTAMOS}`,
      pp(f),
    );
    const condicion = { intact: 0, incomplete: 0, damaged: 0, retired: 0 };
    for (const x of flota.rows) condicion[x.condition_status] = x.n;
    return {
      evolucion: evolucion.rows,
      juegos: juegos.rows.map((x) => ({ id: x.id, titulo: x.name, sesiones: x.sesiones, satisfaccionPromedio: Number(x.satisfaccion) })),
      habilidades: habilidades.rows.map((x) => ({ nombre: x.name, sesiones: x.sesiones })),
      flota: { condicion, prestamosAbiertos: estado.rows[0]!.abiertos, prestamosDevueltos: estado.rows[0]!.devueltos },
    };
  }

  async respuestasPi(f: FiltroDashboard): Promise<{ campos: CampoDeVersion[]; respuestas: RespuestaDeSesion[] }> {
    const campos = await this.client.query<{
      id: string;
      field_key: string;
      label: string;
      field_type: TipoCampoPi;
      options_json: string[] | null;
      version_number: number;
      display_order: number;
    }>(
      `SELECT ff.id, ff.field_key, ff.label, ff.field_type, ff.options_json, t.version_number, ff.display_order
         FROM pi_form_fields ff JOIN pi_form_templates t ON t.id = ff.template_id
        WHERE ff.template_id IN (SELECT DISTINCT gs.template_id FROM game_sessions gs WHERE ${SESIONES})`,
      ps(f),
    );
    const respuestas = await this.client.query<{
      field_id: string;
      fecha: string;
      value_number: string | null;
      value_text: string | null;
      value_boolean: boolean | null;
      value_json: string[] | null;
    }>(
      `SELECT a.field_id, to_char(gs.session_date, 'YYYY-MM-DD') AS fecha, a.value_number, a.value_text, a.value_boolean, a.value_json
         FROM session_field_answers a JOIN game_sessions gs ON gs.id = a.session_id
        WHERE ${SESIONES}`,
      ps(f),
    );
    return {
      campos: campos.rows.map((c) => ({
        id: c.id,
        clave: c.field_key,
        etiqueta: c.label,
        tipo: c.field_type,
        opciones: c.options_json,
        version: c.version_number,
        orden: c.display_order,
      })),
      respuestas: respuestas.rows.map((r) => ({
        campoId: r.field_id,
        fecha: r.fecha,
        numero: num(r.value_number),
        texto: r.value_text,
        booleano: r.value_boolean,
        lista: r.value_json,
      })),
    };
  }

  async sesiones(f: FiltroDashboard, orden: OrdenTabla, ascendente: boolean, pagina: number, limite: number): Promise<FilaSesionDashboard[]> {
    const r = await this.client.query<{
      id: string;
      fecha: string;
      docente: string | null;
      name: string;
      course_group: string;
      student_count: number;
      duration_minutes: number;
      general_satisfaction: number;
    }>(
      `SELECT gs.id, to_char(gs.session_date, 'YYYY-MM-DD') AS fecha, COALESCE(u.full_name, m.invited_email) AS docente, p.name,
              gs.course_group, gs.student_count, gs.duration_minutes, gs.general_satisfaction
         FROM game_sessions gs
         JOIN products p ON p.id = gs.product_id
         JOIN institution_members m ON m.id = gs.teacher_member_id
         LEFT JOIN users u ON u.id = m.user_id
        WHERE ${SESIONES}
        ORDER BY ${ORDEN[orden]} ${ascendente ? 'ASC' : 'DESC'}, gs.session_date DESC, gs.created_at DESC
        LIMIT $8 OFFSET $9`,
      [...ps(f), limite, (pagina - 1) * limite],
    );
    return r.rows.map((x) => ({
      id: x.id,
      fecha: x.fecha,
      docente: x.docente,
      titulo: x.name,
      curso: x.course_group,
      alumnos: x.student_count,
      duracion: x.duration_minutes,
      satisfaccion: x.general_satisfaction,
    }));
  }

  async membrete(institucionId: string): Promise<MembreteInstitucion> {
    const r = await this.client.query<{ legal_name: string; tax_id: string; management_type: 'estatal' | 'privada' | null }>(
      `SELECT legal_name, tax_id, management_type FROM institutions WHERE id = $1`,
      [institucionId],
    );
    const f = r.rows[0]!;
    return { nombre: f.legal_name, cuit: f.tax_id, gestion: f.management_type };
  }

  async sesionesCompletas(f: FiltroDashboard): Promise<SesionExportable[]> {
    const r = await this.client.query<{
      id: string;
      fecha: string;
      docente: string | null;
      name: string;
      course_group: string;
      student_count: number;
      duration_minutes: number;
      general_satisfaction: number;
      version_number: number;
    }>(
      `SELECT gs.id, to_char(gs.session_date, 'YYYY-MM-DD') AS fecha, COALESCE(u.full_name, m.invited_email) AS docente, p.name,
              gs.course_group, gs.student_count, gs.duration_minutes, gs.general_satisfaction, t.version_number
         FROM game_sessions gs
         JOIN products p ON p.id = gs.product_id
         JOIN pi_form_templates t ON t.id = gs.template_id
         JOIN institution_members m ON m.id = gs.teacher_member_id
         LEFT JOIN users u ON u.id = m.user_id
        WHERE ${SESIONES}
        ORDER BY gs.session_date DESC, gs.created_at DESC`,
      ps(f),
    );
    return r.rows.map((x) => ({
      id: x.id,
      fecha: x.fecha,
      docente: x.docente,
      titulo: x.name,
      curso: x.course_group,
      alumnos: x.student_count,
      duracion: x.duration_minutes,
      satisfaccion: x.general_satisfaction,
      version: x.version_number,
    }));
  }

  async respuestasPorSesion(f: FiltroDashboard): Promise<RespuestaExportable[]> {
    const r = await this.client.query<{
      session_id: string;
      field_key: string;
      field_type: TipoCampoPi;
      value_number: string | null;
      value_text: string | null;
      value_boolean: boolean | null;
      value_json: string[] | null;
    }>(
      `SELECT a.session_id, ff.field_key, ff.field_type, a.value_number, a.value_text, a.value_boolean, a.value_json
         FROM session_field_answers a
         JOIN pi_form_fields ff ON ff.id = a.field_id
         JOIN game_sessions gs ON gs.id = a.session_id
        WHERE ${SESIONES}`,
      ps(f),
    );
    return r.rows.map((x) => ({
      sesionId: x.session_id,
      clave: x.field_key,
      tipo: x.field_type,
      numero: num(x.value_number),
      texto: x.value_text,
      booleano: x.value_boolean,
      lista: x.value_json,
    }));
  }

  async rotacionPorEjemplar(f: FiltroDashboard): Promise<RotacionEjemplar[]> {
    // Ejemplares de la suscripción (filtrados por nivel y juego) con sus préstamos del período.
    const r = await this.client.query<{ asset_code: string; name: string; prestamos: number; condition_status: string; location_status: string }>(
      `SELECT pc.asset_code, p.name, pc.condition_status, pc.location_status,
              (SELECT count(*)::int FROM physical_loans l WHERE l.physical_copy_id = pc.id AND ${PRESTAMOS}) AS prestamos
         FROM physical_copies pc JOIN products p ON p.id = pc.product_id
        WHERE (pc.current_subscription_id = $1 OR EXISTS (SELECT 1 FROM physical_loans l2 WHERE l2.physical_copy_id = pc.id AND l2.subscription_id = $1))
          AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM product_levels pl WHERE pl.product_id = pc.product_id AND pl.level_id = $4))
          AND ($5::uuid IS NULL OR pc.product_id = $5)
        ORDER BY lower(p.name), pc.asset_code`,
      pp(f),
    );
    return r.rows.map((x) => ({ codigo: x.asset_code, titulo: x.name, prestamos: x.prestamos, condicion: x.condition_status, ubicacion: x.location_status }));
  }
}
