import type { Pool, PoolClient } from 'pg';
import type { ReportesRepository, ResenasPublicasRepository, UnidadDeTrabajoReportes } from '../../domain/ports/resenas-publicas.repository';
import type { MotivoReporte, ResenaPublica } from '../../domain/resena-publica';

// Juego visible en la tienda: activo y de una editorial activa (o sin editorial).
const JUEGO_ACTIVO = `EXISTS (SELECT 1 FROM products p LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
  WHERE p.id = %s AND p.is_active = true AND (e.id IS NULL OR e.is_active = true))`;

export class ResenasPublicasRepositoryPg implements ResenasPublicasRepository {
  constructor(private readonly db: Pool) {}

  async juegoActivo(productoId: string): Promise<boolean> {
    const r = await this.db.query<{ ok: boolean }>(`SELECT ${JUEGO_ACTIVO.replace('%s', '$1')} AS ok`, [productoId]);
    return r.rows[0]?.ok === true;
  }

  async listar(productoId: string, pagina: number, tamanio: number, usuarioId: string | null): Promise<{ datos: ResenaPublica[]; total: number }> {
    const total = await this.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM reviews WHERE product_id = $1 AND moderation_status IN ('published', 'flagged')`,
      [productoId],
    );
    // RN-07.2: primero las de Aval Institucional, después las más recientes.
    const r = await this.db.query<ResenaPublica>(
      `SELECT r.id, u.full_name AS autor, l.name AS nivel,
              CASE r.verification_source WHEN 'b2c_order' THEN 'compra_verificada' ELSE 'uso_en_ludoteca' END AS verificacion,
              CASE WHEN r.is_institutional_badge THEN i.legal_name END AS aval_institucional,
              r.rating AS calificacion, r.comment AS comentario, r.created_at AS fecha,
              EXISTS (SELECT 1 FROM review_reports rr WHERE rr.review_id = r.id AND rr.user_id = $4) AS reportada_por_mi
         FROM reviews r
         JOIN users u ON u.id = r.user_id
         JOIN levels l ON l.id = r.level_applied_id
         LEFT JOIN institutions i ON i.id = r.institution_id
        WHERE r.product_id = $1 AND r.moderation_status IN ('published', 'flagged')
        ORDER BY r.is_institutional_badge DESC, r.created_at DESC, r.id
        LIMIT $2 OFFSET $3`,
      [productoId, tamanio, (pagina - 1) * tamanio, usuarioId],
    );
    return { datos: r.rows.map((x) => ({ ...x, fecha: new Date(x.fecha).toISOString() })), total: total.rows[0]?.n ?? 0 };
  }
}

class ReportesRepositoryPg implements ReportesRepository {
  constructor(private readonly db: PoolClient) {}

  async bloquearVisible(resenaId: string): Promise<{ estado: 'published' | 'flagged'; aval: boolean } | null> {
    const r = await this.db.query<{ estado: 'published' | 'flagged'; aval: boolean }>(
      `SELECT r.moderation_status AS estado, r.is_institutional_badge AS aval FROM reviews r
        WHERE r.id = $1 AND r.moderation_status IN ('published', 'flagged') AND ${JUEGO_ACTIVO.replace('%s', 'r.product_id')}
        FOR UPDATE OF r`,
      [resenaId],
    );
    return r.rows[0] ?? null;
  }

  async registrarReporte(resenaId: string, usuarioId: string): Promise<boolean> {
    const r = await this.db.query(`INSERT INTO review_reports (review_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [resenaId, usuarioId]);
    return r.rowCount === 1;
  }

  async marcarReportada(resenaId: string): Promise<void> {
    await this.db.query(`UPDATE reviews SET moderation_status = 'flagged' WHERE id = $1`, [resenaId]);
  }

  async ocultarPorReporte(resenaId: string): Promise<void> {
    // V118: mismo criterio que la moderación (RN-35.1): oculta y revoca el aval en un solo UPDATE.
    await this.db.query(`UPDATE reviews SET moderation_status = 'hidden', is_institutional_badge = false WHERE id = $1`, [resenaId]);
  }

  async auditar(e: {
    accion: 'review_flagged' | 'review_auto_hidden_minor_data';
    resenaId: string;
    actorId: string;
    antes: { estado: string; aval: boolean };
    despues: { estado: string; aval: boolean };
    motivo: MotivoReporte;
    detalle: string | null;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO audit_log (action, entity_type, entity_id, actor_user_id, old_values, new_values, module)
       VALUES ($1, 'reviews', $2, $3, $4::jsonb, $5::jsonb, 'b2c')`,
      [
        e.accion,
        e.resenaId,
        e.actorId,
        JSON.stringify({ moderation_status: e.antes.estado, aval: e.antes.aval }),
        JSON.stringify({ moderation_status: e.despues.estado, aval: e.despues.aval, motivo: e.motivo, detalle: e.detalle }),
      ],
    );
  }
}

export class UnidadDeTrabajoReportesPg implements UnidadDeTrabajoReportes {
  constructor(private readonly pool: Pool) {}

  async transaccion<T>(fn: (repo: ReportesRepository) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const resultado = await fn(new ReportesRepositoryPg(client));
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
