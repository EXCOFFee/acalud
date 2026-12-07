import type { PoolClient } from 'pg';
import type {
  AdminOrdenesRepository,
  ContadoresOrdenes,
  EventoOrden,
  FiltroOrdenes,
  OrdenBloqueada,
  OrdenCandidataAVencer,
  OrdenDetalle,
  OrdenFila,
} from '../../domain/ports/admin-ordenes.repository';
import type { MedioPago } from '../../domain/orden-admin';
import type { EstadoPedido, ModalidadEnvio } from '../../domain/pedido';

/** CU-32 trata las órdenes del e-commerce B2C (las B2B v1 de licencias pasaron a Fase 2). */
const B2C = `o.order_type = 'b2c'`;
const MOV_VENTA = 'sale';
const MOV_ANULACION = 'sale_reversal';

export class AdminOrdenesRepositoryPg implements AdminOrdenesRepository {
  constructor(private readonly db: PoolClient) {}

  async contadores(): Promise<ContadoresOrdenes> {
    const r = await this.db.query<{ p: number; t: number; pa: number; pr: number; s: number; ur: number }>(
      `SELECT count(*) FILTER (WHERE status = 'pending')::int AS p,
              count(*) FILTER (WHERE status = 'pending' AND payment_method = 'bank_transfer' AND transfer_receipt_url IS NOT NULL)::int AS t,
              count(*) FILTER (WHERE status = 'paid')::int AS pa,
              count(*) FILTER (WHERE status = 'preparing')::int AS pr,
              count(*) FILTER (WHERE status = 'shipped')::int AS s,
              count(*) FILTER (WHERE status = 'under_review')::int AS ur
         FROM orders o WHERE ${B2C}`,
    );
    const f = r.rows[0]!;
    return { pendientes: f.p, transferenciasPorRevisar: f.t, pagadas: f.pa, enPreparacion: f.pr, despachadas: f.s, enRevision: f.ur };
  }

  async listar(f: FiltroOrdenes): Promise<{ datos: OrdenFila[]; total: number }> {
    const cond = [B2C];
    const args: unknown[] = [];
    const add = (sql: string, v: unknown) => {
      args.push(v);
      cond.push(sql.replace('?', `$${args.length}`));
    };
    if (f.estado) add(`o.status = ?::order_status`, f.estado);
    if (f.medio) add(`o.payment_method = ?`, f.medio);
    // Fechas de calendario en hora argentina (mismo criterio que el resto del Backoffice).
    if (f.desde) add(`o.created_at >= (?::date)::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires'`, f.desde);
    if (f.hasta) add(`o.created_at < ((?::date) + 1)::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires'`, f.hasta);
    if (f.q) {
      args.push(`%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      const n = `$${args.length}`;
      cond.push(`(o.order_number ILIKE ${n} OR u.full_name ILIKE ${n} OR u.email ILIKE ${n})`);
    }
    const where = cond.join(' AND ');
    const total = await this.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM orders o JOIN users u ON u.id = o.user_id WHERE ${where}`, args);
    args.push(f.tamanio, (f.pagina - 1) * f.tamanio);
    const r = await this.db.query<{
      id: string;
      order_number: string;
      created_at: Date;
      full_name: string | null;
      email: string;
      payment_method: MedioPago;
      total: number;
      status: EstadoPedido;
      comprobante: boolean;
    }>(
      `SELECT o.id, o.order_number, o.created_at, u.full_name, u.email, o.payment_method, o.total_amount::float8 AS total,
              o.status, (o.transfer_receipt_url IS NOT NULL) AS comprobante
         FROM orders o JOIN users u ON u.id = o.user_id
        WHERE ${where}
        ORDER BY o.created_at DESC, o.id
        LIMIT $${args.length - 1} OFFSET $${args.length}`,
      args,
    );
    return {
      total: total.rows[0]!.n,
      datos: r.rows.map((x) => ({
        id: x.id,
        numero: x.order_number,
        fecha: x.created_at,
        comprador: x.full_name ?? x.email,
        email: x.email,
        medio: x.payment_method,
        total: x.total,
        estado: x.status,
        tieneComprobante: x.comprobante,
      })),
    };
  }

  async detalle(ordenId: string): Promise<OrdenDetalle | null> {
    const r = await this.db.query<{
      id: string;
      order_number: string;
      created_at: Date;
      status: EstadoPedido;
      full_name: string | null;
      email: string;
      shipping_street: string | null;
      shipping_number: string | null;
      shipping_city: string | null;
      shipping_province: string | null;
      shipping_postal_code: string | null;
      shipping_method: ModalidadEnvio;
      shipping_cost: number;
      total: number;
      payment_method: MedioPago;
      payment_id_mp: string | null;
      comprobante: boolean;
      tracking_code: string | null;
    }>(
      `SELECT o.id, o.order_number, o.created_at, o.status, u.full_name, u.email,
              o.shipping_street, o.shipping_number, o.shipping_city, o.shipping_province, o.shipping_postal_code,
              o.shipping_method, o.shipping_cost::float8 AS shipping_cost, o.total_amount::float8 AS total,
              o.payment_method, o.payment_id_mp, (o.transfer_receipt_url IS NOT NULL) AS comprobante, o.tracking_code
         FROM orders o JOIN users u ON u.id = o.user_id
        WHERE o.id = $1 AND ${B2C}`,
      [ordenId],
    );
    const o = r.rows[0];
    if (!o) return null;
    const lineas = await this.db.query<{ sku: string | null; titulo: string; quantity: number; unit_price: number; discount_applied: number }>(
      `SELECT p.sku, oi.product_name_snapshot AS titulo, oi.quantity, oi.unit_price::float8 AS unit_price, oi.discount_applied
         FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
        WHERE oi.order_id = $1 ORDER BY oi.product_name_snapshot, oi.id`,
      [ordenId],
    );
    const historial = await this.db.query<{ action: string; created_at: Date; actor: string | null; new_values: Record<string, unknown> | null }>(
      `SELECT a.action, a.created_at, COALESCE(u.full_name, u.email) AS actor, a.new_values
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE a.entity_id = $1 ORDER BY a.created_at, a.id`,
      [ordenId],
    );
    return {
      id: o.id,
      numero: o.order_number,
      fecha: o.created_at,
      estado: o.status,
      comprador: { nombre: o.full_name ?? o.email, email: o.email },
      entrega: {
        calle: o.shipping_street,
        numero: o.shipping_number,
        localidad: o.shipping_city,
        provincia: o.shipping_province,
        codigoPostal: o.shipping_postal_code,
        servicio: o.shipping_method,
      },
      lineas: lineas.rows.map((l) => ({ sku: l.sku, titulo: l.titulo, cantidad: l.quantity, precioUnitario: l.unit_price, descuentoPct: l.discount_applied })),
      envio: o.shipping_cost,
      total: o.total,
      pago: { medio: o.payment_method, idExterno: o.payment_id_mp, tieneComprobante: o.comprobante },
      tracking: o.tracking_code,
      historial: historial.rows.map((h): EventoOrden => ({ accion: h.action, fecha: h.created_at, actor: h.actor, datos: h.new_values ?? {} })),
    };
  }

  async comprobante(ordenId: string): Promise<string | null> {
    const r = await this.db.query<{ transfer_receipt_url: string | null }>(`SELECT o.transfer_receipt_url FROM orders o WHERE o.id = $1 AND ${B2C}`, [ordenId]);
    return r.rows[0]?.transfer_receipt_url ?? null;
  }

  async bloquear(ordenId: string): Promise<OrdenBloqueada | null> {
    const r = await this.db.query<{ id: string; order_number: string; status: EstadoPedido; payment_method: MedioPago; email: string; tracking_code: string | null; created_at: Date; tiene_comprobante: boolean }>(
      `SELECT o.id, o.order_number, o.status, o.payment_method, u.email, o.tracking_code, o.created_at,
              (o.transfer_receipt_url IS NOT NULL) AS tiene_comprobante
         FROM orders o JOIN users u ON u.id = o.user_id
        WHERE o.id = $1 AND ${B2C}
          FOR UPDATE OF o`,
      [ordenId],
    );
    const o = r.rows[0];
    return o
      ? { id: o.id, numero: o.order_number, estado: o.status, medio: o.payment_method, email: o.email, tracking: o.tracking_code, creada: o.created_at, tieneComprobante: o.tiene_comprobante }
      : null;
  }

  async candidatasAVencer(ahora: Date, limite: number): Promise<OrdenCandidataAVencer[]> {
    // Cota inferior barata: Mercado Pago vence a las 24 h; la transferencia, a las 48 h hábiles, que
    // nunca son menos de 48 h corridas. El plazo exacto lo calcula el dominio sobre cada candidata.
    const r = await this.db.query<{ id: string; payment_method: MedioPago; created_at: Date; tiene_comprobante: boolean }>(
      `SELECT o.id, o.payment_method, o.created_at, (o.transfer_receipt_url IS NOT NULL) AS tiene_comprobante
         FROM orders o
        WHERE o.status = 'pending' AND ${B2C}
          AND ((o.payment_method = 'mercado_pago' AND o.created_at <= $1::timestamptz - interval '24 hours')
            OR (o.payment_method = 'bank_transfer' AND o.transfer_receipt_url IS NULL AND o.created_at <= $1::timestamptz - interval '48 hours'))
        ORDER BY o.created_at
        LIMIT $2`,
      [ahora, limite],
    );
    return r.rows.map((x) => ({ id: x.id, medio: x.payment_method, creada: x.created_at, tieneComprobante: x.tiene_comprobante }));
  }

  async transicionar(ordenId: string, desde: EstadoPedido, hacia: EstadoPedido, tracking?: string): Promise<boolean> {
    const r = await this.db.query(
      `UPDATE orders SET status = $3::order_status, tracking_code = COALESCE($4, tracking_code), updated_at = now()
        WHERE id = $1 AND status = $2::order_status`,
      [ordenId, desde, hacia, tracking ?? null],
    );
    return (r.rowCount ?? 0) > 0;
  }

  async corregirTracking(ordenId: string, tracking: string): Promise<void> {
    await this.db.query(`UPDATE orders SET tracking_code = $2, updated_at = now() WHERE id = $1`, [ordenId, tracking]);
  }

  async vendidoSegunKardex(ordenId: string): Promise<{ productoId: string; cantidad: number }[]> {
    // Ventas negativas y anulaciones positivas: el neto pendiente de restituir, por producto.
    const r = await this.db.query<{ product_id: string; cantidad: number }>(
      `SELECT product_id, (-sum(quantity))::int AS cantidad
         FROM stock_movements
        WHERE reference = $1 AND movement_type IN ($2::stock_movement_type, $3::stock_movement_type)
        GROUP BY product_id
       HAVING sum(quantity) < 0
        ORDER BY product_id`,
      [ordenId, MOV_VENTA, MOV_ANULACION],
    );
    return r.rows.map((x) => ({ productoId: x.product_id, cantidad: x.cantidad }));
  }

  async restituir(items: { productoId: string; cantidad: number }[], ordenId: string): Promise<void> {
    if (items.length === 0) return;
    const ordenados = [...items].sort((a, b) => a.productoId.localeCompare(b.productoId));
    // RNF-03: productos bloqueados en orden estable (sin interbloqueos con otra cancelación).
    await this.db.query(`SELECT id FROM products WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [ordenados.map((i) => i.productoId)]);
    for (const i of ordenados) {
      await this.db.query(`UPDATE products SET stock = stock + $2, updated_at = now() WHERE id = $1`, [i.productoId, i.cantidad]);
      await this.db.query(
        `INSERT INTO stock_movements (product_id, movement_type, quantity, reference) VALUES ($1, $3::stock_movement_type, $2, $4)`,
        [i.productoId, i.cantidad, MOV_ANULACION, ordenId],
      );
    }
  }

  async auditar(e: { accion: string; ordenId: string; actorId: string; antes: Record<string, unknown>; despues: Record<string, unknown> }): Promise<void> {
    await this.db.query(
      `INSERT INTO audit_log (action, entity_type, entity_id, actor_user_id, old_values, new_values, module)
       VALUES ($1, 'orders', $2, $3, $4::jsonb, $5::jsonb, 'backoffice')`,
      [e.accion, e.ordenId, e.actorId, JSON.stringify(e.antes), JSON.stringify(e.despues)],
    );
  }
}
