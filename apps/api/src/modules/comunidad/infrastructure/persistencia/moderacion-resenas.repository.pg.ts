import type { Pool, PoolClient } from 'pg';
import { renderizar } from '../../../../platform/outbox/plantillas';
import type { EstadoModeracion, FuenteVerificacion } from '../../domain/moderacion-resena';
import { ACCION_AUTO_OCULTA } from '../../domain/resena-publica';
import type {
  ContadoresResenas,
  FiltroResenas,
  ModeracionResenasRepository,
  ResenaBloqueada,
  ResenaDetalle,
  ResenaFila,
  UnidadDeTrabajoModeracion,
} from '../../domain/ports/moderacion-resenas.repository';

const EXTRACTO = 140;

/**
 * V118: la reseña sigue pendiente mientras el último evento de su auditoría sea el ocultamiento automático.
 * Usa el índice ix_auditoria_sujeto (entity_type, entity_id).
 */
const REVISION_PENDIENTE = (r: string) =>
  `COALESCE((SELECT a.action = '${ACCION_AUTO_OCULTA}' FROM audit_log a
              WHERE a.entity_type = 'reviews' AND a.entity_id = ${r}.id
              ORDER BY a.created_at DESC, a.id DESC LIMIT 1), false)`;

export class ModeracionResenasRepositoryPg implements ModeracionResenasRepository {
  constructor(private readonly db: PoolClient) {}

  async contadores(): Promise<ContadoresResenas> {
    const r = await this.db.query<{ f: number; p: number; h: number; a: number; m: number }>(
      `SELECT count(*) FILTER (WHERE moderation_status = 'flagged')::int AS f,
              count(*) FILTER (WHERE moderation_status = 'published')::int AS p,
              count(*) FILTER (WHERE moderation_status = 'hidden')::int AS h,
              count(*) FILTER (WHERE is_institutional_badge)::int AS a,
              count(*) FILTER (WHERE moderation_status = 'hidden' AND ${REVISION_PENDIENTE('r')})::int AS m
         FROM reviews r`,
    );
    const x = r.rows[0]!;
    return { reportadas: x.f, publicadas: x.p, ocultas: x.h, conAval: x.a, revisionMenores: x.m };
  }

  async listar(f: FiltroResenas): Promise<{ datos: ResenaFila[]; total: number }> {
    const cond: string[] = ['true'];
    const args: unknown[] = [];
    const add = (sql: string, v: unknown) => {
      args.push(v);
      cond.push(sql.replace('?', `$${args.length}`));
    };
    if (f.estado) add(`r.moderation_status = ?`, f.estado);
    if (f.fuente) add(`r.verification_source = ?`, f.fuente);
    if (f.producto) add(`p.name ILIKE ?`, `%${f.producto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    if (f.editorialId) add(`p.editorial_partner_id = ?`, f.editorialId);
    if (f.aval !== undefined) add(`r.is_institutional_badge = ?`, f.aval);
    const from = `FROM reviews r JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.user_id
                  JOIN levels l ON l.id = r.level_applied_id LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id`;
    const where = cond.join(' AND ');
    const total = await this.db.query<{ n: number }>(`SELECT count(*)::int AS n ${from} WHERE ${where}`, args);
    args.push(f.tamanio, (f.pagina - 1) * f.tamanio);
    const r = await this.db.query<{
      id: string;
      review_number: string;
      created_at: Date;
      juego: string;
      editorial: string | null;
      autor: string;
      verification_source: FuenteVerificacion;
      nivel: string;
      rating: number;
      comment: string;
      moderation_status: EstadoModeracion;
      is_institutional_badge: boolean;
      pendiente: boolean;
    }>(
      // Paso 3 / RNF-01: primero las ocultadas por datos de menores sin revisar (V118), después las reportadas.
      `SELECT * FROM (
         SELECT r.id, r.review_number, r.created_at, p.name AS juego, e.name AS editorial, COALESCE(u.full_name, u.email) AS autor,
                r.verification_source, l.name AS nivel, r.rating, r.comment, r.moderation_status, r.is_institutional_badge,
                (r.moderation_status = 'hidden' AND ${REVISION_PENDIENTE('r')}) AS pendiente
           ${from} WHERE ${where}
       ) q
        ORDER BY q.pendiente DESC, (q.moderation_status = 'flagged') DESC, q.created_at DESC, q.id
        LIMIT $${args.length - 1} OFFSET $${args.length}`,
      args,
    );
    return {
      total: total.rows[0]!.n,
      datos: r.rows.map((x) => ({
        id: x.id,
        numero: Number(x.review_number),
        fecha: x.created_at,
        juego: x.juego,
        editorial: x.editorial,
        autor: x.autor,
        fuente: x.verification_source,
        nivel: x.nivel,
        calificacion: x.rating,
        extracto: x.comment.length > EXTRACTO ? `${x.comment.slice(0, EXTRACTO).trimEnd()}…` : x.comment,
        estado: x.moderation_status,
        aval: x.is_institutional_badge,
        revisionPendiente: x.pendiente,
      })),
    };
  }

  async detalle(id: string): Promise<ResenaDetalle | null> {
    const r = await this.db.query<{
      id: string;
      review_number: string;
      created_at: Date;
      updated_at: Date;
      juego: string;
      editorial: string | null;
      rating: number;
      nivel: string;
      comment: string;
      full_name: string | null;
      email: string;
      verification_source: FuenteVerificacion;
      order_id: string | null;
      order_number: string | null;
      order_status: string | null;
      institution_id: string | null;
      legal_name: string | null;
      sub_status: string | null;
      moderation_status: EstadoModeracion;
      is_institutional_badge: boolean;
      pendiente: boolean;
    }>(
      `SELECT r.id, r.review_number, r.created_at, r.updated_at, p.name AS juego, e.name AS editorial, r.rating, l.name AS nivel, r.comment,
              u.full_name, u.email, r.verification_source, r.order_id, o.order_number, o.status::text AS order_status,
              r.institution_id, i.legal_name,
              (SELECT s.status FROM subscriptions s WHERE s.institution_id = r.institution_id ORDER BY s.created_at DESC LIMIT 1) AS sub_status,
              r.moderation_status, r.is_institutional_badge,
              (r.moderation_status = 'hidden' AND ${REVISION_PENDIENTE('r')}) AS pendiente
         FROM reviews r
         JOIN products p ON p.id = r.product_id
         JOIN users u ON u.id = r.user_id
         JOIN levels l ON l.id = r.level_applied_id
         LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
         LEFT JOIN orders o ON o.id = r.order_id
         LEFT JOIN institutions i ON i.id = r.institution_id
        WHERE r.id = $1`,
      [id],
    );
    const x = r.rows[0];
    if (!x) return null;
    const h = await this.db.query<{ action: string; created_at: Date; actor: string | null; new_values: Record<string, unknown> | null }>(
      `SELECT a.action, a.created_at, COALESCE(u.full_name, u.email) AS actor, a.new_values
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE a.entity_id = $1 AND a.entity_type = 'reviews' ORDER BY a.created_at, a.id`,
      [id],
    );
    return {
      id: x.id,
      numero: Number(x.review_number),
      creada: x.created_at,
      editada: x.updated_at,
      juego: x.juego,
      editorial: x.editorial,
      calificacion: x.rating,
      nivel: x.nivel,
      comentario: x.comment,
      autor: { nombre: x.full_name ?? x.email, email: x.email },
      fuente: x.verification_source,
      orden: x.order_id && x.order_number ? { id: x.order_id, numero: x.order_number, estado: x.order_status ?? '' } : null,
      institucion: x.institution_id && x.legal_name ? { id: x.institution_id, nombre: x.legal_name, estadoSuscripcion: x.sub_status } : null,
      estado: x.moderation_status,
      aval: x.is_institutional_badge,
      revisionPendiente: x.pendiente,
      historial: h.rows.map((e) => ({ accion: e.action, fecha: e.created_at, actor: e.actor, datos: e.new_values ?? {} })),
    };
  }

  async bloquear(id: string): Promise<ResenaBloqueada | null> {
    const r = await this.db.query<{
      id: string;
      review_number: string;
      moderation_status: EstadoModeracion;
      verification_source: FuenteVerificacion;
      institution_id: string | null;
      is_institutional_badge: boolean;
      juego: string;
      email: string;
      pendiente: boolean;
    }>(
      `SELECT r.id, r.review_number, r.moderation_status, r.verification_source, r.institution_id, r.is_institutional_badge, p.name AS juego, u.email,
              (r.moderation_status = 'hidden' AND ${REVISION_PENDIENTE('r')}) AS pendiente
         FROM reviews r JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.user_id
        WHERE r.id = $1
          FOR UPDATE OF r`,
      [id],
    );
    const x = r.rows[0];
    return x
      ? {
          id: x.id,
          numero: Number(x.review_number),
          estado: x.moderation_status,
          fuente: x.verification_source,
          institucionId: x.institution_id,
          aval: x.is_institutional_badge,
          revisionPendiente: x.pendiente,
          juego: x.juego,
          autorEmail: x.email,
        }
      : null;
  }

  async cambiarEstado(id: string, estado: EstadoModeracion): Promise<void> {
    // updated_at lo pone el trigger trg_reviews_updated.
    await this.db.query(
      `UPDATE reviews SET moderation_status = $2::varchar, is_institutional_badge = CASE WHEN $2::varchar = 'hidden' THEN false ELSE is_institutional_badge END WHERE id = $1`,
      [id, estado],
    );
  }

  async cambiarAval(id: string, aval: boolean): Promise<void> {
    await this.db.query(`UPDATE reviews SET is_institutional_badge = $2 WHERE id = $1`, [id, aval]);
  }

  async auditar(e: { accion: string; resenaId: string; actorId: string; antes: Record<string, unknown>; despues: Record<string, unknown> }): Promise<void> {
    await this.db.query(
      `INSERT INTO audit_log (action, entity_type, entity_id, actor_user_id, old_values, new_values, module)
       VALUES ($1, 'reviews', $2, $3, $4::jsonb, $5::jsonb, 'backoffice')`,
      [e.accion, e.resenaId, e.actorId, JSON.stringify(e.antes), JSON.stringify(e.despues)],
    );
  }

  async avisarAutor(e: { destinatario: string; numero: number; juego: string; motivo: string }): Promise<void> {
    const p = renderizar('resena_ocultada', { numero: e.numero, juego: e.juego, motivo: e.motivo });
    if (p === null) throw new Error('tipo de email sin plantilla: resena_ocultada');
    await this.db.query(`INSERT INTO outbox_emails (template, recipient, subject, body) VALUES ($1, $2, $3, $4)`, ['resena_ocultada', e.destinatario, p.asunto, p.html]);
  }
}

/** Unit of Work de la moderación de reseñas (CU-35): propia del módulo (ADR-002). */
export class UnidadDeTrabajoModeracionPg implements UnidadDeTrabajoModeracion {
  constructor(private readonly pool: Pool) {}

  async transaccion<T>(fn: (repo: ModeracionResenasRepository) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const resultado = await fn(new ModeracionResenasRepositoryPg(client));
      await client.query('COMMIT');
      return resultado;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
