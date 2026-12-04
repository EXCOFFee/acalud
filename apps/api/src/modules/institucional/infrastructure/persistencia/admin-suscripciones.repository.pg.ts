import type { PoolClient } from 'pg';
import type {
  AdminSuscripcionesRepository,
  AlertaSuscripcion,
  FichaSuscripcion,
  FiltroSuscripciones,
  FilaSuscripcion,
  PagoFicha,
} from '../../domain/ports/admin-suscripciones.repository';
import type { CicloFacturacion } from '../../domain/ports/cotizaciones.repository';
import type { EstadoSuscripcion } from '../../domain/ports/suscripcion.repository';

const FECHA = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;
const HOY_AR = `(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date`;
/** RNF-01: "renovaciones próximas a vencer" = próximo vencimiento dentro de los próximos 7 días (o ya pasado). */
const DIAS_AVISO_VENCIMIENTO = 7;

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
}
