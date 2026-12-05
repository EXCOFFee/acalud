import type { Pool, PoolClient } from 'pg';
import { DIAS_PROXIMO_VENCIMIENTO, ESTADOS_COTIZACION_EMITIDA, ESTADOS_INGRESO_B2C, type EstadoSuscripcion, type FiltroMetricas, TIMEOUT_CONSULTA_MS, type VentaProducto } from '../../domain/metricas';
import type { MetricasRepository, ProductoStockBajo, ResumenCartera, ResumenFlota, ResumenOrdenes, UnidadDeTrabajoMetricas } from '../../domain/ports/metricas.repository';

const ZONA = 'America/Argentina/Buenos_Aires';

/** Acumula parámetros posicionales ($1, $2…) mientras se arma un WHERE dinámico. */
class Parametros {
  readonly valores: unknown[] = [];
  agregar(v: unknown): string {
    this.valores.push(v);
    return `$${this.valores.length}`;
  }
}

/** Límites del período en hora argentina: [desde 00:00, hasta + 1 día 00:00). */
function periodo(p: Parametros, f: FiltroMetricas, columna: string): string {
  return `${columna} >= (${p.agregar(f.desde)}::date)::timestamp AT TIME ZONE '${ZONA}'
      AND ${columna} < (${p.agregar(f.hasta)}::date + 1)::timestamp AT TIME ZONE '${ZONA}'`;
}

/** Filtros B2C (editorial / marca propia / aliadas / producto) sobre `products p` + `editorial_partners ep`. */
function filtroProducto(p: Parametros, f: FiltroMetricas): string {
  const c: string[] = [];
  if (f.editorial?.tipo === 'una') c.push(`p.editorial_partner_id = ${p.agregar(f.editorial.id)}::uuid`);
  if (f.editorial?.tipo === 'propia') c.push('ep.is_own_brand = true');
  if (f.editorial?.tipo === 'aliadas') c.push('ep.is_own_brand = false');
  if (f.productoId !== undefined) c.push(`p.id = ${p.agregar(f.productoId)}::uuid`);
  return c.length ? `AND ${c.join(' AND ')}` : '';
}

/** V33: filtros B2B (tipo de gestión y estado) sobre `subscriptions s` + `institutions i`. */
function filtroB2b(p: Parametros, f: FiltroMetricas): string {
  const c: string[] = [];
  if (f.gestion !== undefined) c.push(`i.management_type = ${p.agregar(f.gestion)}`);
  if (f.estadoSuscripcion !== undefined) c.push(`s.status = ${p.agregar(f.estadoSuscripcion)}`);
  return c.length ? `AND ${c.join(' AND ')}` : '';
}

const lista = (p: Parametros, valores: readonly string[]): string => `${p.agregar([...valores])}::text[]`;
const n = (v: unknown): number => Number(v ?? 0);

export class MetricasRepositoryPg implements MetricasRepository {
  constructor(private readonly db: PoolClient) {}

  /** RN-36.1 / RN-36.2: ventas netas por juego + costo promedio ponderado de lotes recibidos hasta el fin del período. */
  async ventasPorProducto(f: FiltroMetricas): Promise<VentaProducto[]> {
    const p = new Parametros();
    const sql = `
      SELECT p.id, p.name, p.sku, ep.id AS editorial_id, ep.name AS editorial, COALESCE(ep.is_own_brand, false) AS propia,
             ep.wholesale_margin_pct::float8 AS margen_ref,
             SUM(oi.quantity)::int AS unidades,
             SUM(oi.unit_price * oi.quantity)::float8 AS ventas,
             SUM(CASE WHEN oi.discount_applied > 0 AND oi.discount_applied < 100
                      THEN oi.unit_price * oi.quantity * oi.discount_applied / (100 - oi.discount_applied) ELSE 0 END)::float8 AS descuento,
             c.promedio::float8 AS costo_promedio
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        JOIN products p ON p.id = oi.product_id
        LEFT JOIN editorial_partners ep ON ep.id = p.editorial_partner_id
        LEFT JOIN LATERAL (
          SELECT SUM(spi.qty_total * spi.unit_cost) / NULLIF(SUM(spi.qty_total), 0) AS promedio
            FROM supplier_purchase_items spi
            JOIN supplier_purchases sp ON sp.id = spi.supplier_purchase_id
           WHERE spi.product_id = p.id AND sp.status = 'received' AND sp.purchase_date <= ${p.agregar(f.hasta)}::date
        ) c ON true
       WHERE o.order_type = 'b2c'
         AND o.status::text = ANY(${lista(p, ESTADOS_INGRESO_B2C)})
         AND ${periodo(p, f, 'o.created_at')}
         ${filtroProducto(p, f)}
       GROUP BY p.id, ep.id, c.promedio`;
    const r = await this.db.query<{
      id: string;
      name: string;
      sku: string | null;
      editorial_id: string | null;
      editorial: string | null;
      propia: boolean;
      margen_ref: number | null;
      unidades: number;
      ventas: number;
      descuento: number;
      costo_promedio: number | null;
    }>(sql, p.valores);
    return r.rows.map((x) => ({
      productoId: x.id,
      titulo: x.name,
      sku: x.sku,
      editorialId: x.editorial_id,
      editorial: x.editorial,
      propia: x.propia,
      margenReferencialPct: x.margen_ref,
      unidades: x.unidades,
      ventas: Math.round(x.ventas * 100) / 100,
      descuentoVolumen: Math.round(x.descuento * 100) / 100,
      costoPromedio: x.costo_promedio,
    }));
  }

  async resumenOrdenes(f: FiltroMetricas): Promise<ResumenOrdenes> {
    const p = new Parametros();
    const filtro = filtroProducto(p, f);
    const conProducto = filtro
      ? `AND EXISTS (SELECT 1 FROM order_items oi JOIN products p ON p.id = oi.product_id LEFT JOIN editorial_partners ep ON ep.id = p.editorial_partner_id WHERE oi.order_id = o.id ${filtro})`
      : '';
    const ingreso = lista(p, ESTADOS_INGRESO_B2C);
    const r = await this.db.query<{ ordenes: number; total: number; envio: number; pendientes: number; canceladas: number }>(
      `SELECT COUNT(*) FILTER (WHERE o.status::text = ANY(${ingreso}))::int AS ordenes,
              COALESCE(SUM(o.total_amount) FILTER (WHERE o.status::text = ANY(${ingreso})), 0)::float8 AS total,
              COALESCE(SUM(o.shipping_cost) FILTER (WHERE o.status::text = ANY(${ingreso})), 0)::float8 AS envio,
              COUNT(*) FILTER (WHERE o.status IN ('pending', 'under_review'))::int AS pendientes,
              COUNT(*) FILTER (WHERE o.status = 'cancelled')::int AS canceladas
         FROM orders o
        WHERE o.order_type = 'b2c' AND ${periodo(p, f, 'o.created_at')} ${conProducto}`,
      p.valores,
    );
    const x = r.rows[0]!;
    return { ordenes: x.ordenes, totalConEnvio: x.total, envio: x.envio, pendientes: x.pendientes, canceladas: x.canceladas };
  }

  /** Paso 4, sección 3: juegos activos en cero o bajo el umbral, con su último costo y lo vendido en el período. */
  async stockBajo(f: FiltroMetricas): Promise<ProductoStockBajo[]> {
    const p = new Parametros();
    const umbral = p.agregar(f.umbralStock);
    const ingreso = lista(p, ESTADOS_INGRESO_B2C);
    const r = await this.db.query<{ id: string; name: string; sku: string | null; editorial: string | null; stock: number; ultimo_costo: number | null; vendidas: number }>(
      `SELECT p.id, p.name, p.sku, ep.name AS editorial, p.stock,
              (SELECT spi.unit_cost::float8 FROM supplier_purchase_items spi JOIN supplier_purchases sp ON sp.id = spi.supplier_purchase_id
                WHERE spi.product_id = p.id AND sp.status = 'received'
                ORDER BY sp.purchase_date DESC, sp.created_at DESC LIMIT 1) AS ultimo_costo,
              COALESCE((SELECT SUM(oi.quantity) FROM order_items oi JOIN orders o ON o.id = oi.order_id
                         WHERE oi.product_id = p.id AND o.order_type = 'b2c' AND o.status::text = ANY(${ingreso})
                           AND ${periodo(p, f, 'o.created_at')}), 0)::int AS vendidas
         FROM products p
         LEFT JOIN editorial_partners ep ON ep.id = p.editorial_partner_id
        WHERE p.is_active AND (p.stock <= 0 OR p.stock < ${umbral}::int) ${filtroProducto(p, f)}
        ORDER BY p.stock, p.name
        LIMIT 200`,
      p.valores,
    );
    return r.rows.map((x) => ({ productoId: x.id, titulo: x.name, sku: x.sku, editorial: x.editorial, stock: x.stock, ultimoCosto: x.ultimo_costo, vendidasEnPeriodo: x.vendidas }));
  }

  /** Paso 4, secciones 2 y 4: cartera B2B, cobros, recurrente y conversión de cotizaciones. */
  async cartera(f: FiltroMetricas, hoy: string): Promise<ResumenCartera> {
    const p1 = new Parametros();
    const estados = await this.db.query<{ status: EstadoSuscripcion; cantidad: number }>(
      `SELECT s.status, COUNT(*)::int AS cantidad FROM subscriptions s JOIN institutions i ON i.id = s.institution_id
        WHERE true ${filtroB2b(p1, f)} GROUP BY s.status`,
      p1.valores,
    );

    const p2 = new Parametros();
    const b2b = filtroB2b(p2, f);
    const cobros = await this.db.query<{ periodo: number; acumulado: number; recurrente: number }>(
      `SELECT COALESCE(SUM(sp.amount) FILTER (WHERE ${periodo(p2, f, 'COALESCE(sp.paid_at, sp.created_at)')}), 0)::float8 AS periodo,
              COALESCE(SUM(sp.amount), 0)::float8 AS acumulado,
              (SELECT COALESCE(SUM(CASE s2.billing_cycle WHEN 'annual' THEN s2.agreed_price / 12 ELSE s2.agreed_price END), 0)::float8
                 FROM subscriptions s2 JOIN institutions i2 ON i2.id = s2.institution_id
                WHERE s2.status = 'active'
                  ${f.gestion !== undefined ? `AND i2.management_type = ${p2.agregar(f.gestion)}` : ''}
                  ${f.estadoSuscripcion !== undefined ? `AND s2.status = ${p2.agregar(f.estadoSuscripcion)}` : ''}) AS recurrente
         FROM subscription_payments sp
         JOIN subscriptions s ON s.id = sp.subscription_id
         JOIN institutions i ON i.id = s.institution_id
        WHERE sp.status = 'approved' ${b2b}`,
      p2.valores,
    );

    // La conversión mide cotizaciones (no suscripciones): solo aplica el tipo de gestión.
    const p3 = new Parametros();
    const conversion = await this.db.query<{ emitidas: number; aprobadas: number }>(
      `SELECT COUNT(*)::int AS emitidas, COUNT(*) FILTER (WHERE q.status = 'approved')::int AS aprobadas
         FROM b2b_quotes q JOIN institutions i ON i.id = q.institution_id
        WHERE q.status = ANY(${lista(p3, ESTADOS_COTIZACION_EMITIDA)}) AND ${periodo(p3, f, 'q.created_at')}
          ${f.gestion !== undefined ? `AND i.management_type = ${p3.agregar(f.gestion)}` : ''}`,
      p3.valores,
    );

    const p4 = new Parametros();
    const desde = p4.agregar(hoy);
    const alertas = await this.db.query<{ id: string; quote_number: string | null; legal_name: string; status: EstadoSuscripcion; next_billing_date: string | null; agreed_price: number; billing_cycle: 'monthly' | 'annual' }>(
      `SELECT s.id, q.quote_number, i.legal_name, s.status, to_char(s.next_billing_date, 'YYYY-MM-DD') AS next_billing_date,
              s.agreed_price::float8 AS agreed_price, s.billing_cycle
         FROM subscriptions s
         JOIN institutions i ON i.id = s.institution_id
         LEFT JOIN b2b_quotes q ON q.id = s.quote_id
        WHERE (s.status = 'past_due'
               OR (s.status = 'active' AND s.next_billing_date BETWEEN ${desde}::date AND ${desde}::date + ${DIAS_PROXIMO_VENCIMIENTO}))
          ${filtroB2b(p4, f)}
        ORDER BY (s.status = 'past_due') DESC, s.next_billing_date NULLS LAST
        LIMIT 200`,
      p4.valores,
    );

    const c = cobros.rows[0]!;
    const v = conversion.rows[0]!;
    return {
      porEstado: Object.fromEntries(estados.rows.map((x) => [x.status, x.cantidad])),
      cobradoPeriodo: Math.round(c.periodo * 100) / 100,
      cobradoAcumulado: Math.round(c.acumulado * 100) / 100,
      recurrenteMensual: Math.round(c.recurrente * 100) / 100,
      cotizacionesEmitidas: v.emitidas,
      cotizacionesAprobadas: v.aprobadas,
      alertas: alertas.rows.map((x) => ({
        id: x.id,
        numeroPresupuesto: x.quote_number === null ? null : Number(x.quote_number),
        institucion: x.legal_name,
        estado: x.status,
        proximoVencimiento: x.next_billing_date,
        precio: x.agreed_price,
        ciclo: x.billing_cycle,
      })),
    };
  }

  /**
   * Paso 4, sección 5: distribución de la flota, inversión en copias activas, tickets abiertos y cargos de recupero.
   * V33: con filtro B2B solo cuentan las copias vinculadas a suscripciones que lo cumplen (las de depósito no tienen escuela).
   */
  async flota(f: FiltroMetricas): Promise<ResumenFlota> {
    const conFiltro = f.gestion !== undefined || f.estadoSuscripcion !== undefined;
    const p = new Parametros();
    const join = conFiltro ? `JOIN subscriptions s ON s.id = pc.current_subscription_id JOIN institutions i ON i.id = s.institution_id` : '';
    const where = conFiltro ? filtroB2b(p, f) : '';
    const copias = await this.db.query<{ location_status: string; condition_status: string; cantidad: number; activas: number; inversion: number }>(
      `SELECT pc.location_status, pc.condition_status, COUNT(*)::int AS cantidad,
              COUNT(*) FILTER (WHERE pc.condition_status <> 'retired' AND pc.location_status NOT IN ('lost', 'transferred_to_retail'))::int AS activas,
              COALESCE(SUM(spi.unit_cost) FILTER (WHERE pc.condition_status <> 'retired' AND pc.location_status NOT IN ('lost', 'transferred_to_retail')), 0)::float8 AS inversion
         FROM physical_copies pc
         LEFT JOIN supplier_purchase_items spi ON spi.id = pc.supplier_purchase_item_id
         ${join}
        WHERE true ${where}
        GROUP BY pc.location_status, pc.condition_status`,
      p.valores,
    );

    const p2 = new Parametros();
    const tickets = await this.db.query<{ abiertos: number; cargos: number }>(
      `SELECT (SELECT COUNT(*) FROM service_tickets st JOIN subscriptions s ON s.id = st.subscription_id JOIN institutions i ON i.id = s.institution_id
                WHERE st.ticket_type IN ('maintenance', 'replacement') AND st.status IN ('open', 'scheduled', 'in_progress') ${filtroB2b(p2, f)})::int AS abiertos,
              (SELECT COALESCE(SUM(ri.replacement_charge_amount), 0) FROM retrieval_items ri
                 JOIN service_tickets st ON st.id = ri.service_ticket_id
                 JOIN subscriptions s ON s.id = st.subscription_id JOIN institutions i ON i.id = s.institution_id
                WHERE true ${filtroB2b(p2, f)})::float8 AS cargos`,
      p2.valores,
    );

    const porUbicacion: Record<string, number> = {};
    const porCondicion: Record<string, number> = {};
    let activas = 0;
    let inversion = 0;
    for (const x of copias.rows) {
      porUbicacion[x.location_status] = (porUbicacion[x.location_status] ?? 0) + n(x.cantidad);
      porCondicion[x.condition_status] = (porCondicion[x.condition_status] ?? 0) + n(x.cantidad);
      activas += n(x.activas);
      inversion += n(x.inversion);
    }
    const t = tickets.rows[0]!;
    return { porUbicacion, porCondicion, copiasActivas: activas, inversion: Math.round(inversion * 100) / 100, ticketsAbiertos: t.abiertos, cargosRecupero: Math.round(t.cargos * 100) / 100 };
  }

  async nombres(f: FiltroMetricas): Promise<{ editorial: string | null; producto: string | null }> {
    const r = await this.db.query<{ editorial: string | null; producto: string | null }>(
      `SELECT (SELECT name FROM editorial_partners WHERE id = $1::uuid) AS editorial, (SELECT name FROM products WHERE id = $2::uuid) AS producto`,
      [f.editorial?.tipo === 'una' ? f.editorial.id : null, f.productoId ?? null],
    );
    return r.rows[0] ?? { editorial: null, producto: null };
  }
}

/** Unit of Work del tablero comercial (CU-36): lecturas en transacción READ ONLY con tope de tiempo (A6). */
export class UnidadDeTrabajoMetricasPg implements UnidadDeTrabajoMetricas {
  constructor(
    private readonly pool: Pool,
    private readonly timeoutMs: number = TIMEOUT_CONSULTA_MS,
  ) {}

  async lectura<T>(fn: (repo: MetricasRepository) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query(`SET LOCAL statement_timeout = ${Math.max(1, Math.floor(this.timeoutMs))}`);
      const r = await fn(new MetricasRepositoryPg(client));
      await client.query('COMMIT');
      return r;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  async auditarExportacion(e: { actorId: string; formato: 'xlsx' | 'csv'; filtros: Record<string, unknown> }): Promise<void> {
    // audit_log.entity_id es obligatorio: cada exportación lleva su propio id (V37).
    await this.pool.query(
      `INSERT INTO audit_log (action, entity_type, entity_id, actor_user_id, new_values, module)
       VALUES ('commercial_report_exported', 'commercial_metrics', gen_random_uuid(), $1, $2::jsonb, 'backoffice')`,
      [e.actorId, JSON.stringify({ formato: e.formato, filtros: e.filtros })],
    );
  }
}
