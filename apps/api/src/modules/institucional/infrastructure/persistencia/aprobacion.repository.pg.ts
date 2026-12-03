import type { PoolClient } from 'pg';
import type { CicloFacturacion } from '../../domain/ports/cotizaciones.repository';
import type { AprobacionRepository, PresupuestoPorAprobar } from '../../domain/ports/aprobacion.repository';

const HOY_AR = `(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date`;

export class AprobacionRepositoryPg implements AprobacionRepository {
  constructor(private readonly client: PoolClient) {}

  async vencerPresupuestos(institucionId: string): Promise<number> {
    const r = await this.client.query(
      `UPDATE b2b_quotes SET status = 'expired'
        WHERE institution_id = $1 AND status = 'sent' AND valid_until < ${HOY_AR}`,
      [institucionId],
    );
    return r.rowCount ?? 0;
  }

  async porAprobar(institucionId: string): Promise<PresupuestoPorAprobar[]> {
    const r = await this.client.query<{
      id: string;
      quote_number: string;
      updated_at: Date;
      valid_until: string;
      custom_price: string;
      billing_cycle: CicloFacturacion;
    }>(
      `SELECT id, quote_number, updated_at, to_char(valid_until, 'YYYY-MM-DD') AS valid_until, custom_price, billing_cycle
         FROM b2b_quotes
        WHERE institution_id = $1 AND status = 'sent' AND valid_until >= ${HOY_AR}
        ORDER BY valid_until, quote_number`,
      [institucionId],
    );
    return r.rows.map((f) => ({
      id: f.id,
      numero: Number(f.quote_number),
      emitidoEn: f.updated_at,
      validaHasta: f.valid_until,
      precio: Number(f.custom_price),
      ciclo: f.billing_cycle,
    }));
  }
}
