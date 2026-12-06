import { StockInsuficiente } from '../domain/errores';
import type { PedidoParaPago, ResultadoPago } from '../domain/pedido';
import type { ReposCheckout, UnidadDeTrabajoCompras } from '../domain/ports/checkout.repository';
import type { PagoExterno, PaymentProvider } from '../../../platform/pagos/payment-provider.port';
import { redondear2 } from '../domain/precio';

/**
 * CU-12 v2 (paso 9, A4, A5, A6) · Notificación de pago de Mercado Pago (webhook ya verificado).
 *  - El estado y el monto se consultan a la pasarela (server-to-server), nunca se confían al aviso.
 *  - Idempotencia por `payment_id` (UNIQUE) para los estados finales: un reintento es un no-op (A5).
 *    Un pago `pending` NO se registra, para que su aprobación posterior (mismo id) se procese (A6).
 *  - Aprobado y con el monto de la orden → `paid` (RN-12.4: solo el webhook lo autoriza).
 *  - Rechazado o cancelado → `cancelled` y se restituye el stock reservado según el kardex (A4).
 *  - Monto distinto → `under_review` con el stock reservado (V26, V52); lo resuelve el Backoffice.
 *  - Órdenes de v1 (sin venta en el kardex): el stock se descuenta recién al aprobarse el pago.
 */
export class ProcesarPago {
  constructor(
    private readonly uow: UnidadDeTrabajoCompras,
    private readonly pagos: PaymentProvider,
  ) {}

  async ejecutar(paymentId: string): Promise<ResultadoPago> {
    const pago = await this.pagos.consultarPago(paymentId);
    const pedidoId = pago.referencia_externa;

    try {
      return await this.uow.transaccion(async (repos) => {
        if (pago.estado === 'pending') return this.pendiente(repos, pago);

        const nuevo = await repos.pagos.registrar({
          paymentId,
          pedidoId,
          estadoMp: pago.estado,
          monto: pago.monto,
          payload: { payment_id: paymentId, estado: pago.estado, monto: pago.monto },
        });
        if (!nuevo) return 'already_processed';

        const pedido = await repos.pedidos.buscarParaPago(pedidoId);
        if (pedido === null) return 'order_not_found';

        if (pago.estado === 'rejected') return this.rechazado(repos, pedido, paymentId);

        if (pedido.estado !== 'pending') {
          // Ej.: un reintento aprobado en la misma preferencia después de que un rechazo canceló la
          // orden (V54). No se reabre: queda la alerta en auditoría para gestionar el reembolso.
          await repos.auditoria.registrar({
            tipo: 'order_payment_after_close',
            sujetoId: pedido.id,
            modulo: 'b2c',
            datos: { estado_orden: pedido.estado, payment_id: paymentId, monto: pago.monto, alerta_admin: true },
          });
          return 'already_processed';
        }

        if (redondear2(pago.monto) !== redondear2(pedido.monto_total)) {
          await repos.pedidos.transicionar(pedido.id, 'pending', 'under_review', paymentId);
          await repos.auditoria.registrar({
            tipo: 'order_payment_under_review',
            sujetoId: pedido.id,
            modulo: 'b2c',
            datos: { motivo: 'monto', monto_notificado: pago.monto, monto_orden: pedido.monto_total, payment_id: paymentId },
          });
          return 'under_review';
        }

        return this.aprobado(repos, pedido, paymentId);
      });
    } catch (error) {
      if (error instanceof StockInsuficiente) {
        // Solo órdenes de v1 (stock no reservado): rollback total y compensación a `under_review`.
        await this.uow.transaccion(async (repos) => {
          await repos.pagos.registrar({
            paymentId,
            pedidoId,
            estadoMp: pago.estado,
            monto: pago.monto,
            payload: { payment_id: paymentId, conflicto_stock: true },
          });
          await repos.pedidos.transicionar(pedidoId, 'pending', 'under_review', paymentId);
          await repos.auditoria.registrar({
            tipo: 'order_payment_under_review',
            sujetoId: pedidoId,
            modulo: 'b2c',
            datos: { motivo: 'stock', alerta_admin: true },
          });
        });
        return 'under_review';
      }
      throw error;
    }
  }

  /** A6: la orden sigue `pending` (stock reservado) y se guarda el id del pago. */
  private async pendiente(repos: ReposCheckout, pago: PagoExterno): Promise<ResultadoPago> {
    const pedido = await repos.pedidos.buscarParaPago(pago.referencia_externa);
    if (pedido === null) return 'order_not_found';
    if (pedido.estado === 'pending') await repos.pedidos.guardarPagoPendiente(pedido.id, pago.payment_id);
    return 'pending';
  }

  /** A4: `pending` → `cancelled` y restitución atómica del stock reservado (kardex, V24/V25). */
  private async rechazado(repos: ReposCheckout, pedido: PedidoParaPago, paymentId: string): Promise<ResultadoPago> {
    if (!(await repos.pedidos.transicionar(pedido.id, 'pending', 'cancelled', paymentId))) return 'rejected';
    const items = await repos.adminOrdenes.vendidoSegunKardex(pedido.id);
    await repos.adminOrdenes.restituir(items, pedido.id);
    await repos.auditoria.registrar({
      tipo: 'order_payment_failed_cancelled',
      sujetoId: pedido.id,
      modulo: 'b2c',
      datos: {
        numero: pedido.numero,
        payment_id: paymentId,
        unidades_restituidas: items.reduce((n, i) => n + i.cantidad, 0),
        items: items.map((i) => ({ producto_id: i.productoId, cantidad: i.cantidad })),
      },
    });
    return 'cancelled';
  }

  /** Paso 9: `pending` → `paid`, correo de confirmación y auditoría. */
  private async aprobado(repos: ReposCheckout, pedido: PedidoParaPago, paymentId: string): Promise<ResultadoPago> {
    if (!(await repos.pedidos.transicionar(pedido.id, 'pending', 'paid', paymentId))) return 'already_processed';

    // Orden de v1: el stock no se reservó al crearla → se descuenta ahora (si falta, rollback total).
    if (!(await repos.stock.ventaRegistrada(pedido.id))) {
      for (const l of [...pedido.lineas].sort((a, b) => a.juego_id.localeCompare(b.juego_id))) {
        if (!(await repos.stock.decrementar(l.juego_id, l.cantidad))) throw new StockInsuficiente();
        await repos.stock.movimientoVenta(l.juego_id, l.cantidad, pedido.id);
      }
    }
    // Orden B2B de v1 (CU-24/D-32): acumula lo comprado en el inventario institucional.
    if (pedido.institution_id !== null) {
      for (const l of pedido.lineas) {
        await repos.inventarioInstitucional.sumarComprado(pedido.institution_id, l.juego_id, l.cantidad);
      }
    }
    // El carrito no se toca: en v2 se vació al crear la orden y, en una orden de v1, hoy puede tener
    // productos nuevos del comprador.

    await repos.outbox.encolar({
      tipo: 'confirmacion_compra',
      destinatario: pedido.email,
      payload: { numero: pedido.numero, total: pedido.monto_total },
    });
    await repos.auditoria.registrar({
      tipo: 'order_paid_mp',
      sujetoId: pedido.id,
      modulo: 'b2c',
      datos: { numero: pedido.numero, payment_id: paymentId, total: pedido.monto_total },
    });
    return 'paid';
  }
}
