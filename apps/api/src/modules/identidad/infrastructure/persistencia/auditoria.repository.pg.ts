import type { Pool, PoolClient } from 'pg';
import type { AuditoriaPort, EventoAuditoria } from '../../domain/ports/unidad-de-trabajo';

type Ejecutor = Pool | PoolClient;

/** Inserta en la tabla de auditoría append-only (NFR-S6): solo INSERT, nunca UPDATE/DELETE. */
export class AuditoriaRepositoryPg implements AuditoriaPort {
  constructor(private readonly db: Ejecutor) {}

  async registrar(evento: EventoAuditoria): Promise<void> {
    await this.db.query(
      `INSERT INTO audit_log (action, entity_type, entity_id, actor_user_id, new_values, ip, module)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
      [
        evento.tipo,
        evento.sujetoTipo,
        evento.sujetoId,
        evento.actorId ?? null,
        JSON.stringify(evento.datos ?? {}),
        evento.ip ?? null,
        evento.modulo ?? null,
      ],
    );
  }

  async contarDesde(accion: string, sujetoId: string, desde: Date): Promise<number> {
    const r = await this.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log WHERE action = $1 AND entity_id = $2 AND created_at >= $3`,
      [accion, sujetoId, desde],
    );
    return r.rows[0]?.n ?? 0;
  }
}
