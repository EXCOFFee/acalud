import type { PoolClient } from 'pg';
import type {
  AdminSuscripcionesRepository,
  AlertaSuscripcion,
  EjemplarBloqueado,
  SuscripcionParaOperar,
  FichaSuscripcion,
  FiltroSuscripciones,
  FilaSuscripcion,
  PagoFicha,
} from '../../domain/ports/admin-suscripciones.repository';
import type { CicloFacturacion } from '../../domain/ports/cotizaciones.repository';
import type { EstadoPago, EstadoSuscripcion } from '../../domain/ports/suscripcion.repository';

const FECHA = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;
const HOY_AR = `(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date`;
/**
 * RNF-01: "renovaciones próximas a vencer" = próximo vencimiento dentro de los próximos 15 días (o ya
 * pasado). Decisión del usuario (2026-12-04): 15 días, por si las escuelas tardan en pagar.
 */
const DIAS_AVISO_VENCIMIENTO = 15;

export class AdminSuscripcionesRepositoryPg implements AdminSuscripcionesRepository {
  constructor(private readonly client: PoolClient) {}

  async listar(f: FiltroSuscripciones): Promise<{ filas: FilaSuscripcion[]; total: number }> {
    // Paso 3: altas pendientes de activación primero, después pagos por revisar, después lo que vence antes.
    const r = await this.client.query<{
      id: string;
      quote_number: string;
      legal_name: string;
      status: EstadoSuscripcion;
      billing_cycle: CicloFacturacion;
      agreed_price: string;
      start_date: string | null;
      next_billing_date: string | null;
      por_revisar: number;
      vence_pronto: boolean;
      total: string;
    }>(
      `SELECT s.id, q.quote_number, i.legal_name, s.status, s.billing_cycle, s.agreed_price,
              ${FECHA('s.start_date')} AS start_date, ${FECHA('s.next_billing_date')} AS next_billing_date,
              (SELECT count(*)::int FROM subscription_payments p WHERE p.subscription_id = s.id AND p.status = 'pending_review') AS por_revisar,
              (s.status IN ('active', 'past_due') AND s.next_billing_date <= ${HOY_AR} + ${DIAS_AVISO_VENCIMIENTO}) AS vence_pronto,
              count(*) OVER () AS total
         FROM subscriptions s
         JOIN institutions i ON i.id = s.institution_id
         JOIN b2b_quotes q ON q.id = s.quote_id
        WHERE ($1::varchar IS NULL OR s.status = $1)
          AND ($2::text IS NULL OR i.legal_name ILIKE '%' || $2 || '%')
        ORDER BY (s.status = 'pending_payment') DESC,
                 (EXISTS (SELECT 1 FROM subscription_payments p WHERE p.subscription_id = s.id AND p.status = 'pending_review')) DESC,
                 s.next_billing_date NULLS LAST, s.created_at DESC
        LIMIT $3 OFFSET $4`,
      [f.estado, f.institucion, f.tamanio, (f.pagina - 1) * f.tamanio],
    );
    return {
      total: Number(r.rows[0]?.total ?? 0),
      filas: r.rows.map((x) => {
        const alerta: AlertaSuscripcion =
          x.status === 'pending_payment' ? 'activar' : x.por_revisar > 0 ? 'pago_por_revisar' : x.vence_pronto ? 'vence_pronto' : null;
        return {
          id: x.id,
          numeroPresupuesto: Number(x.quote_number),
          institucion: x.legal_name,
          estado: x.status,
          ciclo: x.billing_cycle,
          precio: Number(x.agreed_price),
          inicio: x.start_date,
          proximoVencimiento: x.next_billing_date,
          pagosPorRevisar: x.por_revisar,
          alerta,
        };
      }),
    };
  }

  async ficha(id: string): Promise<FichaSuscripcion | null> {
    const r = await this.client.query<{
      id: string;
      quote_id: string;
      quote_number: string;
      status: EstadoSuscripcion;
      billing_cycle: CicloFacturacion;
      agreed_price: string;
      start_date: string | null;
      next_billing_date: string | null;
      custom_workshops_qty: number;
      institution_id: string;
      legal_name: string;
      tax_id: string;
      billing_entity_name: string | null;
    }>(
      `SELECT s.id, s.quote_id, q.quote_number, s.status, s.billing_cycle, s.agreed_price,
              ${FECHA('s.start_date')} AS start_date, ${FECHA('s.next_billing_date')} AS next_billing_date,
              q.custom_workshops_qty, i.id AS institution_id, i.legal_name, i.tax_id, i.billing_entity_name
         FROM subscriptions s JOIN b2b_quotes q ON q.id = s.quote_id JOIN institutions i ON i.id = s.institution_id
        WHERE s.id = $1`,
      [id],
    );
    const s = r.rows[0];
    if (s === undefined) return null;

    const pagos = await this.client.query<{
      id: string;
      period_start: string;
      period_end: string;
      amount: string;
      payment_method: PagoFicha['metodo'];
      status: PagoFicha['estado'];
      rejection_reason: string | null;
      paid_at: Date | null;
      receipt_url: string | null;
    }>(
      `SELECT id, ${FECHA('period_start')} AS period_start, ${FECHA('period_end')} AS period_end, amount, payment_method,
              status, rejection_reason, paid_at, receipt_url
         FROM subscription_payments WHERE subscription_id = $1
        ORDER BY period_start DESC, created_at DESC`,
      [id],
    );

    const items = await this.client.query<{
      product_id: string;
      name: string;
      sku: string | null;
      quantity: number;
      disponibles: { id: string; codigo: string; adquirida_en: string }[] | null;
    }>(
      `SELECT it.product_id, p.name, p.sku, it.quantity,
              (SELECT json_agg(json_build_object('id', pc.id, 'codigo', pc.asset_code, 'adquirida_en', to_char(pc.acquired_at, 'YYYY-MM-DD'))
                               ORDER BY pc.acquired_at, pc.asset_code)
                 FROM physical_copies pc
                WHERE pc.product_id = it.product_id AND pc.location_status = 'warehouse'
                  AND pc.condition_status = 'intact' AND pc.current_subscription_id IS NULL) AS disponibles
         FROM b2b_quote_items it JOIN products p ON p.id = it.product_id
        WHERE it.quote_id = $1
        ORDER BY lower(p.name)`,
      [s.quote_id],
    );

    const asignados = await this.client.query<{ id: string; asset_code: string; name: string; location_status: string; condition_status: string }>(
      `SELECT pc.id, pc.asset_code, p.name, pc.location_status, pc.condition_status
         FROM physical_copies pc JOIN products p ON p.id = pc.product_id
        WHERE pc.current_subscription_id = $1
        ORDER BY pc.asset_code`,
      [id],
    );

    return {
      id: s.id,
      numeroPresupuesto: Number(s.quote_number),
      estado: s.status,
      ciclo: s.billing_cycle,
      precio: Number(s.agreed_price),
      inicio: s.start_date,
      proximoVencimiento: s.next_billing_date,
      jornadasIncluidas: s.custom_workshops_qty,
      institucion: { id: s.institution_id, razonSocial: s.legal_name, cuit: s.tax_id, entidadFacturacion: s.billing_entity_name },
      pagos: pagos.rows.map((p) => ({
        id: p.id,
        periodoInicio: p.period_start,
        periodoFin: p.period_end,
        importe: Number(p.amount),
        metodo: p.payment_method,
        estado: p.status,
        motivoRechazo: p.rejection_reason,
        acreditadoEn: p.paid_at,
        tieneComprobante: p.receipt_url !== null,
      })),
      items: items.rows.map((i) => ({
        productoId: i.product_id,
        titulo: i.name,
        sku: i.sku,
        cantidad: i.quantity,
        disponibles: (i.disponibles ?? []).map((d) => ({ id: d.id, codigo: d.codigo, adquiridaEn: d.adquirida_en })),
      })),
      asignados: asignados.rows.map((a) => ({ id: a.id, codigo: a.asset_code, titulo: a.name, ubicacion: a.location_status, condicion: a.condition_status })),
    };
  }

  async comprobante(suscripcionId: string, pagoId: string): Promise<{ ruta: string | null } | null> {
    const r = await this.client.query<{ receipt_url: string | null }>(
      `SELECT receipt_url FROM subscription_payments WHERE id = $1 AND subscription_id = $2`,
      [pagoId, suscripcionId],
    );
    return r.rows[0] ? { ruta: r.rows[0].receipt_url } : null;
  }

  async bloquear(id: string): Promise<SuscripcionParaOperar | null> {
    const r = await this.client.query<{
      id: string;
      status: EstadoSuscripcion;
      billing_cycle: CicloFacturacion;
      quote_id: string;
      quote_number: string;
      legal_name: string;
      next_billing_date: string | null;
    }>(
      `SELECT s.id, s.status, s.billing_cycle, s.quote_id, q.quote_number, i.legal_name, ${FECHA('s.next_billing_date')} AS next_billing_date
         FROM subscriptions s JOIN b2b_quotes q ON q.id = s.quote_id JOIN institutions i ON i.id = s.institution_id
        WHERE s.id = $1
          FOR UPDATE OF s`,
      [id],
    );
    const f = r.rows[0];
    return f
      ? {
          id: f.id,
          estado: f.status,
          ciclo: f.billing_cycle,
          quoteId: f.quote_id,
          numeroPresupuesto: Number(f.quote_number),
          institucion: f.legal_name,
          proximoVencimiento: f.next_billing_date,
        }
      : null;
  }

  async bloquearPagoInicial(suscripcionId: string): Promise<{ id: string; estado: EstadoPago } | null> {
    const r = await this.client.query<{ id: string; status: EstadoPago }>(
      `SELECT id, status FROM subscription_payments
        WHERE subscription_id = $1 AND status IN ('pending_review', 'approved')
        ORDER BY period_start, created_at LIMIT 1
          FOR UPDATE`,
      [suscripcionId],
    );
    return r.rows[0] ? { id: r.rows[0].id, estado: r.rows[0].status } : null;
  }

  async bloquearPago(suscripcionId: string, pagoId: string): Promise<{ id: string; estado: EstadoPago; periodoFin: string } | null> {
    const r = await this.client.query<{ id: string; status: EstadoPago; period_end: string }>(
      `SELECT id, status, ${FECHA('period_end')} AS period_end FROM subscription_payments WHERE id = $1 AND subscription_id = $2 FOR UPDATE`,
      [pagoId, suscripcionId],
    );
    const f = r.rows[0];
    return f ? { id: f.id, estado: f.status, periodoFin: f.period_end } : null;
  }

  async bloquearEjemplares(ids: string[]): Promise<EjemplarBloqueado[]> {
    const r = await this.client.query<{
      id: string;
      asset_code: string;
      product_id: string;
      name: string;
      location_status: string;
      condition_status: string;
      current_subscription_id: string | null;
    }>(
      `SELECT pc.id, pc.asset_code, pc.product_id, p.name, pc.location_status, pc.condition_status, pc.current_subscription_id
         FROM physical_copies pc JOIN products p ON p.id = pc.product_id
        WHERE pc.id = ANY($1::uuid[])
        ORDER BY pc.id
          FOR UPDATE OF pc`,
      [ids],
    );
    return r.rows.map((f) => ({
      id: f.id,
      codigo: f.asset_code,
      productoId: f.product_id,
      titulo: f.name,
      ubicacion: f.location_status,
      condicion: f.condition_status,
      suscripcionId: f.current_subscription_id,
    }));
  }

  async composicion(quoteId: string): Promise<{ productoId: string; titulo: string; cantidad: number }[]> {
    const r = await this.client.query<{ product_id: string; name: string; quantity: number }>(
      `SELECT it.product_id, p.name, it.quantity FROM b2b_quote_items it JOIN products p ON p.id = it.product_id
        WHERE it.quote_id = $1 ORDER BY lower(p.name)`,
      [quoteId],
    );
    return r.rows.map((f) => ({ productoId: f.product_id, titulo: f.name, cantidad: f.quantity }));
  }

  async disponiblesPorJuego(productoIds: string[]): Promise<Map<string, number>> {
    const r = await this.client.query<{ product_id: string; n: number }>(
      `SELECT product_id, count(*)::int AS n FROM physical_copies
        WHERE product_id = ANY($1::uuid[]) AND location_status = 'warehouse' AND condition_status = 'intact' AND current_subscription_id IS NULL
        GROUP BY product_id`,
      [productoIds],
    );
    return new Map(r.rows.map((f) => [f.product_id, f.n]));
  }

  async hoy(): Promise<string> {
    const r = await this.client.query<{ hoy: string }>(`SELECT to_char(${HOY_AR}, 'YYYY-MM-DD') AS hoy`);
    return r.rows[0]!.hoy;
  }

  async aprobarPagoInicial(pagoId: string, inicio: string, fin: string): Promise<void> {
    await this.client.query(
      `UPDATE subscription_payments SET status = 'approved', period_start = $2::date, period_end = $3::date, paid_at = now() WHERE id = $1`,
      [pagoId, inicio, fin],
    );
  }

  async asignarEjemplares(suscripcionId: string, ids: string[]): Promise<void> {
    await this.client.query(
      `UPDATE physical_copies SET current_subscription_id = $1, location_status = 'assigned_to_school' WHERE id = ANY($2::uuid[])`,
      [suscripcionId, ids],
    );
  }

  async activar(suscripcionId: string, inicio: string): Promise<string> {
    const r = await this.client.query<{ next_billing_date: string }>(
      `UPDATE subscriptions
          SET status = 'active', start_date = $2::date,
              next_billing_date = ($2::date + CASE WHEN billing_cycle = 'annual' THEN interval '1 year' ELSE interval '1 month' END)::date
        WHERE id = $1
       RETURNING ${FECHA('next_billing_date')} AS next_billing_date`,
      [suscripcionId, inicio],
    );
    return r.rows[0]!.next_billing_date;
  }

  async rechazarPago(pagoId: string, motivo: string): Promise<void> {
    await this.client.query(`UPDATE subscription_payments SET status = 'rejected', rejection_reason = $2 WHERE id = $1`, [pagoId, motivo]);
  }

  async aprobarPago(pagoId: string): Promise<void> {
    await this.client.query(`UPDATE subscription_payments SET status = 'approved', paid_at = now() WHERE id = $1`, [pagoId]);
  }

  async renovar(suscripcionId: string, hasta: string): Promise<string> {
    const r = await this.client.query<{ next_billing_date: string }>(
      `UPDATE subscriptions SET status = 'active', next_billing_date = GREATEST(next_billing_date, $2::date)
        WHERE id = $1 RETURNING ${FECHA('next_billing_date')} AS next_billing_date`,
      [suscripcionId, hasta],
    );
    return r.rows[0]!.next_billing_date;
  }

  async pasarAMora(suscripcionId: string): Promise<void> {
    await this.client.query(`UPDATE subscriptions SET status = 'past_due' WHERE id = $1`, [suscripcionId]);
  }

  async contactoEncargado(suscripcionId: string): Promise<{ usuarioId: string | null; email: string | null }> {
    const r = await this.client.query<{ user_id: string | null; email: string | null }>(
      `SELECT m.user_id, COALESCE(u.email, m.invited_email) AS email
         FROM subscriptions s JOIN b2b_quotes q ON q.id = s.quote_id
         JOIN institution_members m ON m.id = q.requested_by_member_id
         LEFT JOIN users u ON u.id = m.user_id
        WHERE s.id = $1`,
      [suscripcionId],
    );
    return { usuarioId: r.rows[0]?.user_id ?? null, email: r.rows[0]?.email ?? null };
  }
}
