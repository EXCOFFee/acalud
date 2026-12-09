import type { PoolClient } from 'pg';
import type {
  EjemplarEscaneado,
  EjemplarLudoteca,
  FichaLudoteca,
  FiltroCatalogoLudoteca,
  JuegoLudoteca,
  LudotecaRepository,
  MembresiaEscuela,
  Opcion,
} from '../../domain/ports/ludoteca.repository';
import type { EstadoSuscripcion } from '../../domain/ports/suscripcion.repository';

interface FilaJuego {
  id: string;
  name: string;
  editorial: string | null;
  image_url: string | null;
  niveles: string[];
  materias: string[];
  habilidades: string[];
  duration_minutes: number | null;
  min_age: number | null;
  max_age: number | null;
  min_players: number | null;
  max_players: number | null;
  disponibles: number;
  prestados: number;
  no_disponibles: number;
  total: number;
  alguno_incompleto: boolean;
}

/**
 * Paso 3 (RN-04): por juego, las copias de la suscripción. Disponibles = en la escuela y ni dañadas
 * ni retiradas; prestadas = on_loan; no disponibles = dañadas/retiradas o con retiro pendiente.
 * RN-01: ninguna columna comercial (price, stock, descuentos) sale de acá.
 */
const SELECT_JUEGOS = `
  SELECT p.id, p.name, ep.name AS editorial, p.image_url,
         ARRAY(SELECT l.name FROM product_levels pl JOIN levels l ON l.id = pl.level_id WHERE pl.product_id = p.id ORDER BY l.display_order) AS niveles,
         ARRAY(SELECT s.name FROM product_subjects ps JOIN subjects s ON s.id = ps.subject_id WHERE ps.product_id = p.id ORDER BY s.name) AS materias,
         ARRAY(SELECT k.name FROM product_soft_skills pk JOIN soft_skills k ON k.id = pk.soft_skill_id WHERE pk.product_id = p.id ORDER BY k.name) AS habilidades,
         p.duration_minutes, p.min_age, p.max_age, p.min_players, p.max_players,
         count(*) FILTER (WHERE pc.location_status = 'assigned_to_school' AND pc.condition_status NOT IN ('damaged', 'retired'))::int AS disponibles,
         count(*) FILTER (WHERE pc.location_status = 'on_loan')::int AS prestados,
         count(*) FILTER (WHERE pc.location_status <> 'on_loan'
                           AND (pc.condition_status IN ('damaged', 'retired') OR pc.location_status = 'pending_retrieval'))::int AS no_disponibles,
         count(*)::int AS total,
         bool_or(pc.location_status = 'assigned_to_school' AND pc.condition_status = 'incomplete') AS alguno_incompleto
    FROM physical_copies pc
    JOIN products p ON p.id = pc.product_id
    LEFT JOIN editorial_partners ep ON ep.id = p.editorial_partner_id
   WHERE pc.current_subscription_id = $1`;

const aJuego = (f: FilaJuego): JuegoLudoteca => ({
  productoId: f.id,
  titulo: f.name,
  editorial: f.editorial,
  imagenUrl: f.image_url,
  niveles: f.niveles,
  materias: f.materias,
  habilidades: f.habilidades,
  duracion: f.duration_minutes,
  edadMin: f.min_age,
  edadMax: f.max_age,
  jugadoresMin: f.min_players,
  jugadoresMax: f.max_players,
  disponibles: f.disponibles,
  prestados: f.prestados,
  noDisponibles: f.no_disponibles,
  total: f.total,
  algunoIncompleto: f.alguno_incompleto ?? false,
});

export class LudotecaRepositoryPg implements LudotecaRepository {
  constructor(private readonly client: PoolClient) {}

  async membresiasActivas(usuarioId: string): Promise<MembresiaEscuela[]> {
    const r = await this.client.query<{ id: string; legal_name: string; role: 'encargado' | 'docente' }>(
      `SELECT i.id, i.legal_name, m.role FROM institution_members m JOIN institutions i ON i.id = m.institution_id
        WHERE m.user_id = $1 AND m.status = 'active' ORDER BY lower(i.legal_name)`,
      [usuarioId],
    );
    return r.rows.map((f) => ({ id: f.id, nombre: f.legal_name, rol: f.role }));
  }

  async suscripcion(institucionId: string): Promise<{ id: string; estado: EstadoSuscripcion } | null> {
    const r = await this.client.query<{ id: string; status: EstadoSuscripcion }>(
      `SELECT id, status FROM subscriptions WHERE institution_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [institucionId],
    );
    return r.rows[0] ? { id: r.rows[0].id, estado: r.rows[0].status } : null;
  }

  async catalogo(suscripcionId: string, f: FiltroCatalogoLudoteca): Promise<JuegoLudoteca[]> {
    const r = await this.client.query<FilaJuego>(
      `${SELECT_JUEGOS}
         AND ($2::text IS NULL OR p.name ILIKE '%' || $2 || '%')
         AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM product_levels x WHERE x.product_id = p.id AND x.level_id = $3))
         AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM product_subjects x WHERE x.product_id = p.id AND x.subject_id = $4))
         AND ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM product_soft_skills x WHERE x.product_id = p.id AND x.soft_skill_id = $5))
         AND ($6::int IS NULL OR p.duration_minutes <= $6)
         AND ($7::int IS NULL OR ((p.min_players IS NULL OR p.min_players <= $7) AND (p.max_players IS NULL OR p.max_players >= $7)))
       GROUP BY p.id, ep.name
      HAVING NOT $8::boolean
          OR count(*) FILTER (WHERE pc.location_status = 'assigned_to_school' AND pc.condition_status NOT IN ('damaged', 'retired')) > 0
       ORDER BY lower(p.name)`,
      [suscripcionId, f.q, f.nivelId, f.materiaId, f.habilidadId, f.duracionMax, f.jugadores, f.soloDisponibles],
    );
    return r.rows.map(aJuego);
  }

  async opcionesDeFiltro(suscripcionId: string): Promise<{ niveles: Opcion[]; materias: Opcion[]; habilidades: Opcion[] }> {
    const productos = `SELECT DISTINCT product_id FROM physical_copies WHERE current_subscription_id = $1`;
    // V108: una consulta por vez. Este repositorio trabaja sobre UNA conexión (PoolClient, dentro de la
    // transacción con RLS): ahí un Promise.all no paraleliza nada y pg@9 lo rechaza.
    const n = await this.client.query<{ id: string; name: string }>(
      `SELECT DISTINCT l.id, l.name, l.display_order FROM product_levels x JOIN levels l ON l.id = x.level_id
        WHERE x.product_id IN (${productos}) ORDER BY l.display_order`,
      [suscripcionId],
    );
    const m = await this.client.query<{ id: string; name: string }>(
      `SELECT DISTINCT s.id, s.name FROM product_subjects x JOIN subjects s ON s.id = x.subject_id WHERE x.product_id IN (${productos}) ORDER BY s.name`,
      [suscripcionId],
    );
    const h = await this.client.query<{ id: string; name: string }>(
      `SELECT DISTINCT k.id, k.name FROM product_soft_skills x JOIN soft_skills k ON k.id = x.soft_skill_id WHERE x.product_id IN (${productos}) ORDER BY k.name`,
      [suscripcionId],
    );
    const a = (rows: { id: string; name: string }[]): Opcion[] => rows.map((x) => ({ id: x.id, nombre: x.name }));
    return { niveles: a(n.rows), materias: a(m.rows), habilidades: a(h.rows) };
  }

  async cantidadEjemplares(suscripcionId: string): Promise<number> {
    const r = await this.client.query<{ n: number }>(`SELECT count(*)::int AS n FROM physical_copies WHERE current_subscription_id = $1`, [suscripcionId]);
    return r.rows[0]!.n;
  }

  async ficha(suscripcionId: string, productoId: string): Promise<FichaLudoteca | null> {
    const r = await this.client.query<
      FilaJuego & { description: string | null; pedagogical_summary: string | null; continuity_plan_notes: string | null; tutorial_url: string | null }
    >(
      `${SELECT_JUEGOS.replace('SELECT p.id,', 'SELECT p.description, p.pedagogical_summary, p.continuity_plan_notes, p.tutorial_url, p.id,')}
         AND p.id = $2
       GROUP BY p.id, ep.name`,
      [suscripcionId, productoId],
    );
    const f = r.rows[0];
    if (f === undefined) return null;
    return {
      ...aJuego(f),
      descripcion: f.description,
      resumenPedagogico: f.pedagogical_summary,
      notasContinuidad: f.continuity_plan_notes,
      tutorialUrl: f.tutorial_url,
    };
  }

  async ejemplares(suscripcionId: string, productoId: string): Promise<EjemplarLudoteca[]> {
    const r = await this.client.query<{
      id: string;
      asset_code: string;
      location_status: string;
      condition_status: string;
      docente: string | null;
      course_group: string | null;
      loaned_at: Date | null;
      tickets: { tipo: string; estado: string }[] | null;
    }>(
      `SELECT pc.id, pc.asset_code, pc.location_status, pc.condition_status,
              COALESCE(u.full_name, m.invited_email) AS docente, l.course_group, l.loaned_at,
              (SELECT json_agg(json_build_object('tipo', t.ticket_type, 'estado', t.status))
                 FROM service_tickets t WHERE t.physical_copy_id = pc.id AND t.status <> 'closed') AS tickets
         FROM physical_copies pc
         LEFT JOIN physical_loans l ON l.physical_copy_id = pc.id AND l.returned_at IS NULL
         LEFT JOIN institution_members m ON m.id = l.teacher_member_id
         LEFT JOIN users u ON u.id = m.user_id
        WHERE pc.current_subscription_id = $1 AND pc.product_id = $2
        ORDER BY pc.asset_code`,
      [suscripcionId, productoId],
    );
    return r.rows.map((x) => ({
      id: x.id,
      codigo: x.asset_code,
      ubicacion: x.location_status,
      condicion: x.condition_status,
      prestamo: x.loaned_at ? { docente: x.docente, curso: x.course_group ?? '', desde: x.loaned_at } : null,
      ticketsAbiertos: x.tickets ?? [],
    }));
  }

  async ejemplarPorCodigo(suscripcionId: string, codigo: string): Promise<EjemplarEscaneado | null> {
    const r = await this.client.query<{
      id: string;
      asset_code: string;
      product_id: string;
      titulo: string;
      location_status: string;
      condition_status: string;
      prestamo_id: string | null;
      teacher_member_id: string | null;
      docente: string | null;
      course_group: string | null;
      loaned_at: Date | null;
      tickets: { tipo: string; estado: string }[] | null;
    }>(
      `SELECT pc.id, pc.asset_code, pc.product_id, p.name AS titulo, pc.location_status, pc.condition_status,
              l.id AS prestamo_id, l.teacher_member_id, COALESCE(u.full_name, m.invited_email) AS docente,
              l.course_group, l.loaned_at,
              (SELECT json_agg(json_build_object('tipo', t.ticket_type, 'estado', t.status))
                 FROM service_tickets t WHERE t.physical_copy_id = pc.id AND t.status <> 'closed') AS tickets
         FROM physical_copies pc
         JOIN products p ON p.id = pc.product_id
         LEFT JOIN physical_loans l ON l.physical_copy_id = pc.id AND l.returned_at IS NULL
         LEFT JOIN institution_members m ON m.id = l.teacher_member_id
         LEFT JOIN users u ON u.id = m.user_id
        WHERE pc.current_subscription_id = $1 AND upper(pc.asset_code) = upper($2)`,
      [suscripcionId, codigo],
    );
    const x = r.rows[0];
    if (x === undefined) return null;
    return {
      id: x.id,
      codigo: x.asset_code,
      productoId: x.product_id,
      titulo: x.titulo,
      ubicacion: x.location_status,
      condicion: x.condition_status,
      prestamo:
        x.prestamo_id !== null && x.teacher_member_id !== null && x.loaned_at !== null
          ? { id: x.prestamo_id, docenteMiembroId: x.teacher_member_id, docente: x.docente, curso: x.course_group ?? '', desde: x.loaned_at }
          : null,
      ticketsAbiertos: x.tickets ?? [],
    };
  }

  async tienePrestamoActivo(suscripcionId: string, miembroId: string, productoId: string): Promise<boolean> {
    const r = await this.client.query(
      `SELECT 1 FROM physical_loans l JOIN physical_copies pc ON pc.id = l.physical_copy_id
        WHERE l.subscription_id = $1 AND l.teacher_member_id = $2 AND pc.product_id = $3 AND l.returned_at IS NULL LIMIT 1`,
      [suscripcionId, miembroId, productoId],
    );
    return (r.rowCount ?? 0) > 0;
  }
}
