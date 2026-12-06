import type { Pool, PoolClient } from 'pg';
import { renderizar } from '../../../../platform/outbox/plantillas';
import type { EstadoModeracion, FuenteVerificacion } from '../../domain/moderacion-resena';
import type {
  JuegoAResenar,
  ReposResenaVerificada,
  ResenaPropiaBloqueada,
  ResenasVerificadasRepository,
  UnidadDeTrabajoResenaVerificada,
} from '../../domain/ports/resenas-verificadas.repository';
import {
  ESTADOS_ORDEN_VERIFICADA,
  ESTADOS_SUSCRIPCION_VERIFICADA,
  type MiResena,
  type NivelAplicable,
  type Respaldo,
} from '../../domain/resena-verificada';

type Ejecutor = Pool | PoolClient;

/** CU-15 · lecturas compartidas por el formulario y por la revalidación dentro de la transacción. */
class LecturasResenaPg implements ResenasVerificadasRepository {
  constructor(protected readonly db: Ejecutor) {}

  async juego(productoId: string): Promise<JuegoAResenar | null> {
    const r = await this.db.query<JuegoAResenar>(
      `SELECT p.id, p.name AS nombre, p.image_url AS imagen_url, e.name AS editorial
         FROM products p LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
        WHERE p.id = $1 AND p.is_active = true AND (e.id IS NULL OR e.is_active = true)`,
      [productoId],
    );
    return r.rows[0] ?? null;
  }

  async nombreAutor(usuarioId: string): Promise<string> {
    const r = await this.db.query<{ full_name: string }>(`SELECT full_name FROM users WHERE id = $1`, [usuarioId]);
    return r.rows[0]?.full_name ?? '';
  }

  async respaldos(usuarioId: string, productoId: string): Promise<Respaldo[]> {
    // B2C: la compra confirmada más reciente que incluye el juego (RN-06).
    const compra = await this.db.query<{ id: string; order_number: string }>(
      `SELECT o.id, o.order_number
         FROM orders o
        WHERE o.user_id = $1 AND o.order_type = 'b2c'::order_type
          AND o.status::text = ANY($3::text[])
          AND EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.product_id = $2)
        ORDER BY o.created_at DESC
        LIMIT 1`,
      [usuarioId, productoId, ESTADOS_ORDEN_VERIFICADA],
    );
    // B2B (V6): escuelas donde es miembro activo y usó el juego él mismo (préstamo o sesión a su nombre).
    const escuelas = await this.db.query<{ id: string; legal_name: string }>(
      `SELECT i.id, i.legal_name
         FROM institution_members m
         JOIN institutions i ON i.id = m.institution_id
        WHERE m.user_id = $1 AND m.status = 'active'
          AND (
            EXISTS (SELECT 1 FROM physical_loans l
                      JOIN physical_copies c ON c.id = l.physical_copy_id
                      JOIN subscriptions s ON s.id = l.subscription_id
                     WHERE l.teacher_member_id = m.id AND c.product_id = $2
                       AND s.institution_id = m.institution_id AND s.status = ANY($3::text[]))
            OR EXISTS (SELECT 1 FROM game_sessions g
                         JOIN subscriptions s ON s.id = g.subscription_id
                        WHERE g.teacher_member_id = m.id AND g.product_id = $2
                          AND s.institution_id = m.institution_id AND s.status = ANY($3::text[]))
          )
        ORDER BY i.legal_name, i.id`,
      [usuarioId, productoId, ESTADOS_SUSCRIPCION_VERIFICADA],
    );
    const lista: Respaldo[] = compra.rows.map((o) => ({ tipo: 'b2c_order', pedido_id: o.id, numero_pedido: o.order_number }));
    for (const e of escuelas.rows) lista.push({ tipo: 'b2b_ludoteca', institucion_id: e.id, institucion: e.legal_name });
    return lista;
  }

  async miResena(usuarioId: string, productoId: string): Promise<MiResena | null> {
    const r = await this.db.query<MiResena>(
      `SELECT r.id, r.review_number::int AS numero, r.rating AS calificacion, r.level_applied_id AS nivel_id, r.comment AS comentario,
              r.verification_source AS verificacion, i.legal_name AS institucion, r.is_institutional_badge AS aval_institucional,
              r.moderation_status AS estado
         FROM reviews r LEFT JOIN institutions i ON i.id = r.institution_id
        WHERE r.user_id = $1 AND r.product_id = $2`,
      [usuarioId, productoId],
    );
    return r.rows[0] ?? null;
  }

  async niveles(): Promise<NivelAplicable[]> {
    const r = await this.db.query<NivelAplicable>(
      `SELECT id, name AS nombre, allowed_in_b2b AS admitido_en_ludoteca FROM levels ORDER BY display_order, name`,
    );
    return r.rows;
  }
}

export class ResenasVerificadasRepositoryPg extends LecturasResenaPg {
  constructor(db: Pool) {
    super(db);
  }
}

class ReposResenaVerificadaPg extends LecturasResenaPg implements ReposResenaVerificada {
  constructor(db: PoolClient) {
    super(db);
  }

  async bloquearPropia(usuarioId: string, productoId: string): Promise<ResenaPropiaBloqueada | null> {
    const r = await this.db.query<{
      id: string;
      numero: number;
      fuente: FuenteVerificacion;
      estado: EstadoModeracion;
      aval: boolean;
      calificacion: number;
      nivel_id: string;
      comentario: string;
    }>(
      `SELECT id, review_number::int AS numero, verification_source AS fuente, moderation_status AS estado,
              is_institutional_badge AS aval, rating AS calificacion, level_applied_id AS nivel_id, comment AS comentario
         FROM reviews WHERE user_id = $1 AND product_id = $2 FOR UPDATE`,
      [usuarioId, productoId],
    );
    const f = r.rows[0];
    if (!f) return null;
    return { id: f.id, numero: f.numero, fuente: f.fuente, estado: f.estado, aval: f.aval, calificacion: f.calificacion, nivelId: f.nivel_id, comentario: f.comentario };
  }

  async insertar(e: { usuarioId: string; productoId: string; respaldo: Respaldo; calificacion: number; nivelId: string; comentario: string }): Promise<{ id: string; numero: number } | null> {
    const r = await this.db.query<{ id: string; numero: number }>(
      `INSERT INTO reviews (user_id, product_id, verification_source, order_id, institution_id, level_applied_id, rating, comment,
                            is_institutional_badge, moderation_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, 'published')
       ON CONFLICT ON CONSTRAINT uq_review_user_product DO NOTHING
       RETURNING id, review_number::int AS numero`,
      [
        e.usuarioId,
        e.productoId,
        e.respaldo.tipo,
        e.respaldo.tipo === 'b2c_order' ? e.respaldo.pedido_id : null,
        e.respaldo.tipo === 'b2b_ludoteca' ? e.respaldo.institucion_id : null,
        e.nivelId,
        e.calificacion,
        e.comentario,
      ],
    );
    return r.rows[0] ?? null;
  }

  async actualizar(id: string, e: { calificacion: number; nivelId: string; comentario: string; quitarAval: boolean }): Promise<void> {
    await this.db.query(
      `UPDATE reviews SET rating = $2, level_applied_id = $3, comment = $4,
              is_institutional_badge = CASE WHEN $5::boolean THEN false ELSE is_institutional_badge END
        WHERE id = $1`,
      [id, e.calificacion, e.nivelId, e.comentario, e.quitarAval],
    );
  }

  async auditar(e: { accion: 'review_published' | 'review_updated'; resenaId: string; actorId: string; antes: Record<string, unknown> | null; despues: Record<string, unknown> }): Promise<void> {
    await this.db.query(
      `INSERT INTO audit_log (action, entity_type, entity_id, actor_user_id, old_values, new_values, module)
       VALUES ($1, 'reviews', $2, $3, $4::jsonb, $5::jsonb, 'b2c')`,
      [e.accion, e.resenaId, e.actorId, e.antes === null ? null : JSON.stringify(e.antes), JSON.stringify(e.despues)],
    );
  }

  async avisarBackofficeAvalPerdido(e: { numero: number; juego: string }): Promise<void> {
    const p = renderizar('resena_aval_a_revisar', { numero: e.numero, juego: e.juego });
    if (p === null) throw new Error('tipo de email sin plantilla: resena_aval_a_revisar');
    await this.db.query(
      `INSERT INTO outbox_emails (template, recipient, subject, body)
       SELECT 'resena_aval_a_revisar', email, $1, $2 FROM users WHERE role = 'admin'`,
      [p.asunto, p.html],
    );
  }
}

/** Unit of Work de CU-15: reseña y auditoría en una sola transacción (RNF-03). */
export class UnidadDeTrabajoResenaVerificadaPg implements UnidadDeTrabajoResenaVerificada {
  constructor(private readonly pool: Pool) {}

  async transaccion<T>(fn: (repos: ReposResenaVerificada) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const resultado = await fn(new ReposResenaVerificadaPg(client));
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
