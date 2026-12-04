import type { PoolClient } from 'pg';
import type { CicloFacturacion } from '../../domain/ports/cotizaciones.repository';
import type { EstadoCotizacion } from '../../domain/ports/presupuestos.repository';
import type {
  CotizacionVista,
  EscuelaEncargada,
  EstadoPago,
  EstadoSuscripcion,
  PagoVista,
  SuscripcionBloqueada,
  SuscripcionRepository,
  SuscripcionVista,
} from '../../domain/ports/suscripcion.repository';

const FECHA = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;

export class SuscripcionRepositoryPg implements SuscripcionRepository {
  constructor(private readonly client: PoolClient) {}

  async escuelasComoEncargado(usuarioId: string): Promise<EscuelaEncargada[]> {
    const r = await this.client.query<{ id: string; legal_name: string }>(
      `SELECT i.id, i.legal_name FROM institution_members m JOIN institutions i ON i.id = m.institution_id
        WHERE m.user_id = $1 AND m.role = 'encargado' AND m.status = 'active'
        ORDER BY lower(i.legal_name)`,
      [usuarioId],
    );
    return r.rows.map((f) => ({ id: f.id, nombre: f.legal_name }));
  }

  async suscripcionActual(institucionId: string): Promise<SuscripcionVista | null> {
    const r = await this.client.query<{
      id: string;
      status: EstadoSuscripcion;
      billing_cycle: CicloFacturacion;
      agreed_price: string;
      start_date: string | null;
      next_billing_date: string | null;
      quote_number: string;
      informado: boolean;
    }>(
      `SELECT s.id, s.status, s.billing_cycle, s.agreed_price, ${FECHA('s.start_date')} AS start_date,
              ${FECHA('s.next_billing_date')} AS next_billing_date, q.quote_number,
              EXISTS (SELECT 1 FROM subscription_payments p
                       WHERE p.subscription_id = s.id AND p.period_start = s.next_billing_date
                         AND p.status IN ('pending_review', 'approved')) AS informado
         FROM subscriptions s JOIN b2b_quotes q ON q.id = s.quote_id
        WHERE s.institution_id = $1
        ORDER BY s.created_at DESC LIMIT 1`,
      [institucionId],
    );
    const f = r.rows[0];
    if (f === undefined) return null;
    return {
      id: f.id,
      estado: f.status,
      ciclo: f.billing_cycle,
      precio: Number(f.agreed_price),
      inicio: f.start_date,
      proximoVencimiento: f.next_billing_date,
      numeroPresupuesto: Number(f.quote_number),
      proximoPeriodoInformado: f.informado,
    };
  }

  async cotizaciones(institucionId: string): Promise<CotizacionVista[]> {
    const r = await this.client.query<{
      id: string;
      quote_number: string;
      created_at: Date;
      billing_cycle: CicloFacturacion;
      status: EstadoCotizacion;
      valid_until: string | null;
      custom_price: string | null;
      pdf_url: string | null;
    }>(
      `SELECT id, quote_number, created_at, billing_cycle, status, ${FECHA('valid_until')} AS valid_until, custom_price, pdf_url
         FROM b2b_quotes WHERE institution_id = $1
        ORDER BY created_at DESC`,
      [institucionId],
    );
    return r.rows.map((f) => ({
      id: f.id,
      numero: Number(f.quote_number),
      solicitadaEn: f.created_at,
      ciclo: f.billing_cycle,
      estado: f.status,
      validaHasta: f.valid_until,
      // Mientras está 'requested' Acalud todavía no fijó el importe.
      precio: f.custom_price === null ? null : Number(f.custom_price),
      tienePdf: f.pdf_url !== null,
    }));
  }

  async pagos(institucionId: string): Promise<PagoVista[]> {
    const r = await this.client.query<{
      id: string;
      period_start: string;
      period_end: string;
      amount: string;
      payment_method: PagoVista['metodo'];
      status: EstadoPago;
      rejection_reason: string | null;
      paid_at: Date | null;
      receipt_url: string | null;
      reemplazable: boolean;
    }>(
      `SELECT p.id, ${FECHA('p.period_start')} AS period_start, ${FECHA('p.period_end')} AS period_end, p.amount,
              p.payment_method, p.status, p.rejection_reason, p.paid_at, p.receipt_url,
              (p.status = 'rejected'
                 AND s.status IN ('pending_payment', 'active', 'past_due')
                 AND NOT EXISTS (SELECT 1 FROM subscription_payments o
                                  WHERE o.subscription_id = p.subscription_id AND o.period_start = p.period_start
                                    AND o.status IN ('pending_review', 'approved'))) AS reemplazable
         FROM subscription_payments p JOIN subscriptions s ON s.id = p.subscription_id
        WHERE s.institution_id = $1
        ORDER BY p.period_start DESC, p.created_at DESC`,
      [institucionId],
    );
    return r.rows.map((f) => ({
      id: f.id,
      periodoInicio: f.period_start,
      periodoFin: f.period_end,
      importe: Number(f.amount),
      metodo: f.payment_method,
      estado: f.status,
      motivoRechazo: f.rejection_reason,
      acreditadoEn: f.paid_at,
      tieneComprobante: f.receipt_url !== null,
      reemplazable: f.reemplazable,
    }));
  }

  async comprobante(institucionId: string, pagoId: string): Promise<{ ruta: string | null } | null> {
    const r = await this.client.query<{ receipt_url: string | null }>(
      `SELECT p.receipt_url FROM subscription_payments p JOIN subscriptions s ON s.id = p.subscription_id
        WHERE p.id = $1 AND s.institution_id = $2`,
      [pagoId, institucionId],
    );
    return r.rows[0] ? { ruta: r.rows[0].receipt_url } : null;
  }

  async bloquearActual(institucionId: string): Promise<SuscripcionBloqueada | null> {
    const r = await this.client.query<{
      id: string;
      status: EstadoSuscripcion;
      billing_cycle: CicloFacturacion;
      agreed_price: string;
      next_billing_date: string | null;
    }>(
      `SELECT id, status, billing_cycle, agreed_price, ${FECHA('next_billing_date')} AS next_billing_date
         FROM subscriptions WHERE institution_id = $1
        ORDER BY created_at DESC LIMIT 1
        FOR UPDATE`,
      [institucionId],
    );
    const f = r.rows[0];
    return f
      ? { id: f.id, estado: f.status, ciclo: f.billing_cycle, precio: Number(f.agreed_price), proximoVencimiento: f.next_billing_date }
      : null;
  }

  async pago(
    suscripcionId: string,
    pagoId: string,
  ): Promise<{ estado: EstadoPago; periodoInicio: string; periodoFin: string; importe: number } | null> {
    const r = await this.client.query<{ status: EstadoPago; period_start: string; period_end: string; amount: string }>(
      `SELECT status, ${FECHA('period_start')} AS period_start, ${FECHA('period_end')} AS period_end, amount
         FROM subscription_payments WHERE id = $1 AND subscription_id = $2`,
      [pagoId, suscripcionId],
    );
    const f = r.rows[0];
    return f ? { estado: f.status, periodoInicio: f.period_start, periodoFin: f.period_end, importe: Number(f.amount) } : null;
  }

  async vigenteDelPeriodo(suscripcionId: string, periodoInicio: string): Promise<'pending_review' | 'approved' | null> {
    const r = await this.client.query<{ status: 'pending_review' | 'approved' }>(
      `SELECT status FROM subscription_payments
        WHERE subscription_id = $1 AND period_start = $2::date AND status IN ('pending_review', 'approved')
        LIMIT 1`,
      [suscripcionId, periodoInicio],
    );
    return r.rows[0]?.status ?? null;
  }

  async registrarPago(p: {
    suscripcionId: string;
    periodoInicio: string;
    periodoFin: string | null;
    ciclo: CicloFacturacion;
    importe: number;
    metodo: 'transfer' | 'purchase_order';
    comprobante: string;
  }): Promise<{ id: string; periodoFin: string }> {
    const r = await this.client.query<{ id: string; period_end: string }>(
      `INSERT INTO subscription_payments (subscription_id, period_start, period_end, amount, payment_method, receipt_url, status)
       VALUES ($1, $2::date,
               COALESCE($3::date, ($2::date + CASE WHEN $4::varchar = 'annual' THEN interval '1 year' ELSE interval '1 month' END)::date),
               $5, $6, $7, 'pending_review')
       RETURNING id, ${FECHA('period_end')} AS period_end`,
      [p.suscripcionId, p.periodoInicio, p.periodoFin, p.ciclo, p.importe, p.metodo, p.comprobante],
    );
    return { id: r.rows[0]!.id, periodoFin: r.rows[0]!.period_end };
  }
}
