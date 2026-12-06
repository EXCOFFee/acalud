import { randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { renderizar } from '../../../../platform/outbox/plantillas';
import type { LineaConJuego } from '../../domain/carrito';
import { AdminOrdenesRepositoryPg } from './admin-ordenes.repository.pg';
import { COLUMNAS_JUEGO } from './carrito.repository.pg';
import type { EstadoPedido, MedioPago, NuevoPedido, PedidoParaPago } from '../../domain/pedido';
import type {
  AuditoriaCheckout,
  CarritoCheckout,
  EventoAuditoriaOrden,
  InventarioInstitucionalCheckout,
  OutboxCheckout,
  PagoRepositorio,
  PedidoRepositorio,
  ReposCheckout,
  StockRepositorio,
  UnidadDeTrabajoCompras,
} from '../../domain/ports/checkout.repository';

/**
 * Nombres exactos de valores de la base de los que depende este adapter, en un solo lugar para que
 * un renombre en una migración se refleje en un punto y no rompa en silencio.
 */
const VALOR_ORDER_TYPE_B2C = 'b2c';
const VALOR_ORIGEN_COTIZACION_LOCAL = 'local_fallback';
const VALOR_MOVIMIENTO_VENTA = 'sale';

/** Carrito B2C = el personal (V45). */
const CARRITO_PERSONAL = 'c.user_id = $1 AND c.institution_context_id IS NULL';

function nuevoNumero(): string {
  return `ACA-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
}

class PedidoRepositorioPg implements PedidoRepositorio {
  constructor(private readonly db: PoolClient) {}

  async crear(datos: NuevoPedido): Promise<{ id: string; numero: string }> {
    const numero = nuevoNumero();
    const d = datos.domicilio_snapshot;
    // RN-12.1: solo B2C (CHECK ck_orders_buyer_coherence exige institution_id nulo). `cart_id`
    // queda nulo: el carrito se vació en esta misma transacción (en v1 se vaciaba al pagar).
    // `shipping_quote_source` guarda qué adaptador cotizó, no el transportista.
    const r = await this.db.query<{ id: string }>(
      `INSERT INTO orders
         (order_number, order_type, user_id, payment_method,
          shipping_street, shipping_number, shipping_city, shipping_province, shipping_postal_code,
          shipping_method, shipping_cost, shipping_quote_source, total_amount, subtotal, discount_total)
       VALUES ($1, $2::order_type, $3, $4, $5, $6, $7, $8, $9, $10::shipping_modality, $11,
               $12::shipping_quote_source, $13, $14, $15)
       RETURNING id`,
      [
        numero,
        VALOR_ORDER_TYPE_B2C,
        datos.cuenta_id,
        datos.medio_pago,
        d?.calle ?? null,
        d?.numero ?? null,
        d?.localidad ?? null,
        d?.provincia ?? null,
        d?.codigo_postal ?? null,
        datos.envio_modalidad,
        datos.envio_costo,
        datos.envio_modalidad === 'acalud_pickup' ? null : VALOR_ORIGEN_COTIZACION_LOCAL,
        datos.monto_total,
        datos.subtotal,
        datos.descuento_total,
      ],
    );
    const id = r.rows[0]!.id;
    for (const l of datos.lineas) {
      await this.db.query(
        `INSERT INTO order_items
           (order_id, product_id, product_name_snapshot, quantity, unit_price, discount_applied)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, l.juego_id, l.nombre_snapshot, l.cantidad, l.precio_unitario_snapshot, l.descuento_pct_snapshot],
      );
    }
    return { id, numero };
  }

  async buscarParaPago(pedidoId: string): Promise<PedidoParaPago | null> {
    const r = await this.db.query<{
      id: string;
      numero: string;
      estado: EstadoPedido;
      monto_total: number;
      email: string;
      institution_id: string | null;
      lineas: { juego_id: string; cantidad: number }[];
    }>(
      `SELECT p.id, p.order_number AS numero, p.status AS estado, p.total_amount::float8 AS monto_total,
              p.institution_id, u.email,
              COALESCE(
                json_agg(json_build_object('juego_id', pl.product_id, 'cantidad', pl.quantity) ORDER BY pl.id)
                  FILTER (WHERE pl.id IS NOT NULL), '[]'
              ) AS lineas
         FROM orders p
         JOIN users u ON u.id = p.user_id
         LEFT JOIN order_items pl ON pl.order_id = p.id
        WHERE p.id = $1
        GROUP BY p.id, p.order_number, p.status, p.total_amount, p.institution_id, u.email`,
      [pedidoId],
    );
    return r.rows[0] ?? null;
  }

  async transicionar(
    pedidoId: string,
    origen: EstadoPedido,
    destino: EstadoPedido,
    paymentIdMp?: string,
  ): Promise<boolean> {
    const r = await this.db.query(
      // Guarda de máquina de estados (ADR-002): prohibido el UPDATE directo del estado.
      `UPDATE orders SET status = $3::order_status, payment_id_mp = COALESCE($4, payment_id_mp), updated_at = now()
        WHERE id = $1 AND status = $2::order_status`,
      [pedidoId, origen, destino, paymentIdMp ?? null],
    );
    return (r.rowCount ?? 0) > 0;
  }

  async guardarPagoPendiente(pedidoId: string, paymentIdMp: string): Promise<void> {
    await this.db.query(
      `UPDATE orders SET payment_id_mp = $2, updated_at = now() WHERE id = $1 AND status = 'pending'::order_status`,
      [pedidoId, paymentIdMp],
    );
  }

  async guardarPreferencia(pedidoId: string, preferenciaId: string): Promise<void> {
    await this.db.query('UPDATE orders SET payment_preference_id = $2 WHERE id = $1', [
      pedidoId,
      preferenciaId,
    ]);
  }

  async correoDeCuenta(cuentaId: string): Promise<string | null> {
    const r = await this.db.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [cuentaId]);
    return r.rows[0]?.email ?? null;
  }

  async correosBackoffice(): Promise<string[]> {
    const r = await this.db.query<{ email: string }>(
      `SELECT email FROM users WHERE role = 'admin' ORDER BY email`,
    );
    return r.rows.map((x) => x.email);
  }

  async bloquearPropia(
    pedidoId: string,
    cuentaId: string,
  ): Promise<{ id: string; numero: string; estado: EstadoPedido; medio: MedioPago; comprobante: string | null } | null> {
    const r = await this.db.query<{ id: string; order_number: string; status: EstadoPedido; payment_method: MedioPago; transfer_receipt_url: string | null }>(
      `SELECT id, order_number, status, payment_method, transfer_receipt_url
         FROM orders WHERE id = $1 AND user_id = $2 AND order_type = 'b2c'::order_type
          FOR UPDATE`,
      [pedidoId, cuentaId],
    );
    const o = r.rows[0];
    return o ? { id: o.id, numero: o.order_number, estado: o.status, medio: o.payment_method, comprobante: o.transfer_receipt_url } : null;
  }

  async guardarComprobante(pedidoId: string, ruta: string): Promise<void> {
    await this.db.query(`UPDATE orders SET transfer_receipt_url = $2, updated_at = now() WHERE id = $1`, [pedidoId, ruta]);
  }
}

class StockRepositorioPg implements StockRepositorio {
  constructor(private readonly db: PoolClient) {}

  async decrementar(juegoId: string, cantidad: number): Promise<boolean> {
    const r = await this.db.query(
      `UPDATE products SET stock = stock - $2
        WHERE id = $1 AND stock >= $2`,
      [juegoId, cantidad],
    );
    return (r.rowCount ?? 0) > 0;
  }

  async movimientoVenta(juegoId: string, cantidad: number, referencia: string): Promise<void> {
    await this.db.query(
      `INSERT INTO stock_movements (product_id, movement_type, quantity, reference)
       VALUES ($1, $4::stock_movement_type, $2, $3)`,
      [juegoId, -cantidad, referencia, VALOR_MOVIMIENTO_VENTA],
    );
  }

  async ventaRegistrada(referencia: string): Promise<boolean> {
    const r = await this.db.query(
      `SELECT 1 FROM stock_movements WHERE reference = $1 AND movement_type = $2::stock_movement_type LIMIT 1`,
      [referencia, VALOR_MOVIMIENTO_VENTA],
    );
    return r.rows.length > 0;
  }
}

class PagoRepositorioPg implements PagoRepositorio {
  constructor(private readonly db: PoolClient) {}

  async registrar(datos: {
    paymentId: string;
    pedidoId: string;
    estadoMp: string;
    monto: number;
    payload: Record<string, unknown>;
  }): Promise<boolean> {
    const r = await this.db.query(
      `INSERT INTO processed_payments (payment_id, order_id, status, notified_amount, raw_payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (payment_id) DO NOTHING`,
      [datos.paymentId, datos.pedidoId, datos.estadoMp, datos.monto, JSON.stringify(datos.payload)],
    );
    return (r.rowCount ?? 0) > 0;
  }
}

class CarritoCheckoutPg implements CarritoCheckout {
  constructor(private readonly db: PoolClient) {}

  async leer(cuentaId: string): Promise<LineaConJuego[]> {
    const r = await this.db.query<LineaConJuego>(
      `SELECT ${COLUMNAS_JUEGO}, ci.quantity AS cantidad
         FROM carts c
         JOIN cart_items ci ON ci.cart_id = c.id
         JOIN products p ON p.id = ci.product_id
         LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
        WHERE ${CARRITO_PERSONAL}
        ORDER BY ci.created_at, ci.id`,
      [cuentaId],
    );
    return r.rows;
  }

  async leerBloqueando(cuentaId: string): Promise<LineaConJuego[]> {
    // RNF-03: FOR UPDATE solo sobre `products`, en orden de id (sin interbloqueos entre compras).
    const r = await this.db.query<LineaConJuego>(
      `SELECT ${COLUMNAS_JUEGO}, ci.quantity AS cantidad
         FROM carts c
         JOIN cart_items ci ON ci.cart_id = c.id
         JOIN products p ON p.id = ci.product_id
         LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
        WHERE ${CARRITO_PERSONAL}
        ORDER BY p.id
          FOR UPDATE OF p`,
      [cuentaId],
    );
    return r.rows;
  }

  async vaciarDeCuenta(cuentaId: string): Promise<void> {
    await this.db.query(
      `DELETE FROM cart_items ci USING carts c WHERE ci.cart_id = c.id AND ${CARRITO_PERSONAL}`,
      [cuentaId],
    );
  }
}

class InventarioInstitucionalCheckoutPg implements InventarioInstitucionalCheckout {
  constructor(private readonly db: PoolClient) {}

  async sumarComprado(institutionId: string, productId: string, cantidad: number): Promise<void> {
    // Cierra D-32: confirmado el pago B2B, acumula lo adquirido (UNIQUE institution_id+product_id).
    await this.db.query(
      `INSERT INTO institutional_inventories (institution_id, product_id, quantity_purchased)
       VALUES ($1, $2, $3)
       ON CONFLICT (institution_id, product_id)
       DO UPDATE SET quantity_purchased = institutional_inventories.quantity_purchased + EXCLUDED.quantity_purchased`,
      [institutionId, productId, cantidad],
    );
  }
}

class OutboxCheckoutPg implements OutboxCheckout {
  constructor(private readonly db: PoolClient) {}

  async encolar(email: {
    tipo: string;
    destinatario: string;
    payload: Record<string, unknown>;
  }): Promise<void> {
    // El mensaje se guarda ya renderizado: la fila del outbox queda completa e inmutable dentro
    // de la misma transacción del pago (ver OutboxRepositoryPg).
    const plantilla = renderizar(email.tipo, email.payload);
    if (plantilla === null) throw new Error(`tipo de email sin plantilla: ${email.tipo}`);

    await this.db.query(
      `INSERT INTO outbox_emails (template, recipient, subject, body)
       VALUES ($1, $2, $3, $4)`,
      [email.tipo, email.destinatario, plantilla.asunto, plantilla.html],
    );
  }
}

class AuditoriaCheckoutPg implements AuditoriaCheckout {
  constructor(private readonly db: PoolClient) {}

  async registrar(evento: EventoAuditoriaOrden): Promise<void> {
    // v2 (RNF-06): entity_type 'orders' y module 'b2c'. Los eventos heredados de v1 conservan 'order'.
    await this.db.query(
      `INSERT INTO audit_log (action, entity_type, entity_id, actor_user_id, new_values, module)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [
        evento.tipo,
        evento.modulo ? 'orders' : 'order',
        evento.sujetoId,
        evento.actorId ?? null,
        JSON.stringify(evento.datos ?? {}),
        evento.modulo ?? null,
      ],
    );
  }
}

/**
 * Unit of Work de Compras (ADR-002): una transacción para el checkout/pago. Provee los repos
 * ligados al mismo cliente; commit total o rollback total.
 */
export class UnidadDeTrabajoComprasPg implements UnidadDeTrabajoCompras {
  constructor(private readonly pool: Pool) {}

  async transaccion<T>(fn: (repos: ReposCheckout) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const repos: ReposCheckout = {
        pedidos: new PedidoRepositorioPg(client),
        stock: new StockRepositorioPg(client),
        pagos: new PagoRepositorioPg(client),
        carrito: new CarritoCheckoutPg(client),
        inventarioInstitucional: new InventarioInstitucionalCheckoutPg(client),
        outbox: new OutboxCheckoutPg(client),
        auditoria: new AuditoriaCheckoutPg(client),
        adminOrdenes: new AdminOrdenesRepositoryPg(client),
      };
      const resultado = await fn(repos);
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
