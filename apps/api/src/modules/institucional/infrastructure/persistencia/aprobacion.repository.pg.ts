import type { PoolClient } from 'pg';
import type { CicloFacturacion } from '../../domain/ports/cotizaciones.repository';
import type {
  AprobacionRepository,
  CotizacionBloqueada,
  MetodoPagoB2B,
  PresupuestoPorAprobar,
} from '../../domain/ports/aprobacion.repository';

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

  async vencerTodos(): Promise<{ id: string; institucionId: string; numero: number }[]> {
    const r = await this.client.query<{ id: string; institution_id: string; quote_number: string }>(
      `UPDATE b2b_quotes SET status = 'expired'
        WHERE status = 'sent' AND valid_until < ${HOY_AR}
        RETURNING id, institution_id, quote_number`,
    );
    return r.rows.map((f) => ({ id: f.id, institucionId: f.institution_id, numero: Number(f.quote_number) }));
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

  async bloquear(cotizacionId: string): Promise<CotizacionBloqueada | null> {
    // RNF-03: dos aprobaciones simultáneas (doble clic, dos encargados) se ordenan acá.
    const r = await this.client.query<{
      institution_id: string;
      quote_number: string;
      status: CotizacionBloqueada['estado'];
      valid_until: string | null;
      vencida: boolean;
      custom_price: string | null;
      billing_cycle: CicloFacturacion;
    }>(
      `SELECT institution_id, quote_number, status, to_char(valid_until, 'YYYY-MM-DD') AS valid_until,
              COALESCE(valid_until < ${HOY_AR}, false) AS vencida, custom_price, billing_cycle
         FROM b2b_quotes WHERE id = $1 FOR UPDATE`,
      [cotizacionId],
    );
    const f = r.rows[0];
    if (f === undefined) return null;
    const s = await this.client.query(`SELECT 1 FROM subscriptions WHERE quote_id = $1`, [cotizacionId]);
    return {
      institucionId: f.institution_id,
      numero: Number(f.quote_number),
      estado: f.status,
      validaHasta: f.valid_until,
      vencida: f.vencida,
      precio: f.custom_price === null ? null : Number(f.custom_price),
      ciclo: f.billing_cycle,
      tieneSuscripcion: (s.rowCount ?? 0) > 0,
    };
  }

  async aprobar(d: {
    cotizacionId: string;
    institucionId: string;
    ciclo: CicloFacturacion;
    precio: number;
    metodo: MetodoPagoB2B;
    comprobante: string | null;
    pagoAprobado: boolean;
  }): Promise<{ suscripcionId: string; pagoId: string }> {
    await this.client.query(`UPDATE b2b_quotes SET status = 'approved' WHERE id = $1`, [d.cotizacionId]);
    const s = await this.client.query<{ id: string }>(
      `INSERT INTO subscriptions (institution_id, quote_id, billing_cycle, agreed_price, status)
       VALUES ($1, $2, $3, $4, 'pending_payment') RETURNING id`,
      [d.institucionId, d.cotizacionId, d.ciclo, d.precio],
    );
    const suscripcionId = s.rows[0]!.id;
    const p = await this.client.query<{ id: string }>(
      `INSERT INTO subscription_payments (subscription_id, period_start, period_end, amount, payment_method, receipt_url, status, paid_at)
       VALUES ($1, ${HOY_AR}, (${HOY_AR} + CASE WHEN $2::varchar = 'annual' THEN interval '1 year' ELSE interval '1 month' END)::date,
               $3, $4, $5, $6::varchar, CASE WHEN $6::varchar = 'approved' THEN now() END)
       RETURNING id`,
      [suscripcionId, d.ciclo, d.precio, d.metodo, d.comprobante, d.pagoAprobado ? 'approved' : 'pending_review'],
    );
    return { suscripcionId, pagoId: p.rows[0]!.id };
  }

  async rechazar(cotizacionId: string): Promise<void> {
    await this.client.query(`UPDATE b2b_quotes SET status = 'rejected' WHERE id = $1`, [cotizacionId]);
  }

  async avisoMpProcesado(paymentId: string): Promise<boolean> {
    const r = await this.client.query(`SELECT 1 FROM b2b_mp_payments WHERE payment_id = $1`, [paymentId]);
    return (r.rowCount ?? 0) > 0;
  }

  async registrarAvisoMp(a: {
    paymentId: string;
    cotizacionId: string;
    estadoMp: 'approved' | 'rejected';
    monto: number;
    resultado: 'approved' | 'rejected' | 'amount_mismatch' | 'not_approvable';
    pagoId: string | null;
  }): Promise<void> {
    await this.client.query(
      `INSERT INTO b2b_mp_payments (payment_id, quote_id, mp_status, amount, result, subscription_payment_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [a.paymentId, a.cotizacionId, a.estadoMp, a.monto, a.resultado, a.pagoId],
    );
  }
}
