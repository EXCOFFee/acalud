import type { LineaConJuego } from '../domain/carrito';
import {
  CarritoNoCheckouteable,
  ImportesActualizados,
  PagoIndisponible,
  StockAlConfirmar,
  TransferenciaNoDisponible,
  type JuegoSinStock,
  type ResumenImportes,
} from '../domain/errores';
import type { Domicilio, LineaPedido, MedioPago, ModalidadEnvio } from '../domain/pedido';
import type { ReposCheckout, UnidadDeTrabajoCompras } from '../domain/ports/checkout.repository';
import type { PaymentProvider } from '../../../platform/pagos/payment-provider.port';
import { calcularCarrito, redondear2 } from '../domain/precio';
import { type DatosTransferencia, VIGENCIA_TRANSFERENCIA_HORAS } from '../domain/transferencia';
import type { CalcularEnvio } from './calcular-envio';

export interface IniciarCheckoutInput {
  cuentaId: string;
  medioPago: MedioPago;
  modalidadEnvio: ModalidadEnvio;
  /** null solo en el retiro por el punto Acalud. */
  codigoPostal: string | null;
  domicilio: Domicilio | null;
  /** CU-12 A7: el total que el comprador vio en el resumen (Paso 3). */
  totalEsperado: number;
}

export interface CheckoutIniciado {
  pedido_id: string;
  numero: string;
  medio_pago: MedioPago;
  /** Mercado Pago: a dónde redirigir. null en transferencia. */
  init_point: string | null;
  resumen: ResumenImportes;
  /** Transferencia (A2): datos para pagar y plazo de reserva. null en Mercado Pago. */
  transferencia: (DatosTransferencia & { vigencia_horas: number }) | null;
}

/** Huella del carrito para detectar cambios entre la cotización del envío y la transacción. */
function huella(lineas: LineaConJuego[]): string {
  return lineas
    .map((l) => `${l.juego_id}:${l.cantidad}`)
    .sort()
    .join('|');
}

/** CU-12 A3: juegos inactivos (o de editorial inactiva, V42) o sin stock comercial suficiente. */
function sinStock(lineas: LineaConJuego[]): JuegoSinStock[] {
  return lineas
    .filter((l) => !(l.activo ?? true) || l.stock_actual < l.cantidad)
    .map((l) => ({ juego_id: l.juego_id, nombre: l.nombre, disponible: (l.activo ?? true) ? Math.max(l.stock_actual, 0) : 0 }));
}

/**
 * CU-12 v2 · Finalizar compra B2C (pasos 2 y 6–7, A2, A3, A7, A8).
 *
 * El envío se cotiza FUERA de la transacción (puede ser una llamada al correo). Adentro, con las
 * filas de `products` bloqueadas en orden de id (RNF-03), se revalida stock y estado, se recalculan
 * los importes (RN-12.2) y se comparan con lo que vio el comprador (A7); se reserva el stock
 * (RN-12.3), se crea la orden `pending`, se vacía el carrito y se audita.
 *
 * La preferencia de Mercado Pago se crea DENTRO de la transacción, al final: si la pasarela falla,
 * el rollback deja todo como estaba (A8: ni stock descontado ni carrito vacío). Una preferencia
 * huérfana por un COMMIT fallido no tiene efecto: su webhook no encontraría la orden.
 */
export class IniciarCheckout {
  constructor(
    private readonly uow: UnidadDeTrabajoCompras,
    private readonly pagos: PaymentProvider,
    private readonly envio: CalcularEnvio,
    private readonly transferencia: DatosTransferencia | null,
  ) {}

  async ejecutar(input: IniciarCheckoutInput): Promise<CheckoutIniciado> {
    if (input.medioPago === 'bank_transfer' && this.transferencia === null) throw new TransferenciaNoDisponible();

    // Paso 2: revalidación previa (sin bloquear) y cotización del envío fuera de la transacción.
    const previa = await this.uow.transaccion((repos) => repos.carrito.leer(input.cuentaId));
    if (previa.length === 0) throw new CarritoNoCheckouteable('Tu carrito está vacío');
    const faltantes = sinStock(previa);
    if (faltantes.length > 0) throw new StockAlConfirmar(faltantes);
    const envioCosto = await this.costoEnvio(input, previa);

    return this.uow.transaccion(async (repos) => {
      // Paso 6: bloqueo pesimista ordenado + revalidación estricta (A3).
      const lineas = await repos.carrito.leerBloqueando(input.cuentaId);
      if (lineas.length === 0) throw new CarritoNoCheckouteable('Tu carrito está vacío');
      if (huella(lineas) !== huella(previa)) {
        throw new CarritoNoCheckouteable('Tu carrito cambió mientras confirmabas la compra. Revisá el resumen y volvé a intentar.');
      }
      const sinStockAhora = sinStock(lineas);
      if (sinStockAhora.length > 0) throw new StockAlConfirmar(sinStockAhora);

      // Recálculo autoritativo (RN-12.2) y A7: si cambió algún importe, no se crea la orden.
      const vista = calcularCarrito(lineas, null);
      const resumen: ResumenImportes = {
        subtotal: vista.subtotal,
        descuento_total: vista.descuento_total,
        envio_costo: envioCosto,
        total: redondear2(vista.total + envioCosto),
      };
      if (redondear2(input.totalEsperado) !== resumen.total) throw new ImportesActualizados(resumen);

      // RN-12.3: reserva atómica del stock comercial (las filas ya están bloqueadas).
      for (const l of lineas) {
        if (!(await repos.stock.decrementar(l.juego_id, l.cantidad))) throw new StockAlConfirmar(sinStock([l]));
      }

      const lineasPedido: LineaPedido[] = vista.lineas.map((l) => ({
        juego_id: l.juego_id,
        nombre_snapshot: l.nombre,
        cantidad: l.cantidad,
        precio_unitario_snapshot: l.precio_unitario,
        descuento_pct_snapshot: l.descuento_pct,
      }));
      const pedido = await repos.pedidos.crear({
        cuenta_id: input.cuentaId,
        medio_pago: input.medioPago,
        domicilio_snapshot: input.modalidadEnvio === 'acalud_pickup' ? null : input.domicilio,
        envio_modalidad: input.modalidadEnvio,
        envio_costo: envioCosto,
        subtotal: resumen.subtotal,
        descuento_total: resumen.descuento_total,
        monto_total: resumen.total,
        lineas: lineasPedido,
      });
      for (const l of lineas) await repos.stock.movimientoVenta(l.juego_id, l.cantidad, pedido.id);
      await repos.carrito.vaciarDeCuenta(input.cuentaId);

      const transferencia = input.medioPago === 'bank_transfer';
      await repos.auditoria.registrar({
        tipo: transferencia ? 'order_created_transfer' : 'order_created',
        sujetoId: pedido.id,
        actorId: input.cuentaId,
        modulo: 'b2c',
        datos: { numero: pedido.numero, medio_pago: input.medioPago, envio: input.modalidadEnvio, ...resumen },
      });

      if (transferencia) {
        const datos = { ...this.transferencia!, vigencia_horas: VIGENCIA_TRANSFERENCIA_HORAS };
        await this.avisarTransferencia(repos, input.cuentaId, pedido.numero, resumen.total, datos);
        return { pedido_id: pedido.id, numero: pedido.numero, medio_pago: input.medioPago, init_point: null, resumen, transferencia: datos };
      }

      // Paso 7: preferencia de pago (sin datos de tarjeta, RNF-04). Si falla → rollback total (A8).
      let pref;
      try {
        pref = await this.pagos.crearPreferencia({
          pedido_id: pedido.id,
          monto_total: resumen.total,
          descripcion: `Pedido ${pedido.numero}`,
        });
      } catch {
        throw new PagoIndisponible();
      }
      await repos.pedidos.guardarPreferencia(pedido.id, pref.preferencia_id);
      return { pedido_id: pedido.id, numero: pedido.numero, medio_pago: input.medioPago, init_point: pref.init_point, resumen, transferencia: null };
    });
  }

  /** Paso 3 (Paso 1 del checkout): el costo es la cotización del servidor (CU-11), nunca la del cliente. */
  private async costoEnvio(input: IniciarCheckoutInput, lineas: LineaConJuego[]): Promise<number> {
    if (input.modalidadEnvio === 'acalud_pickup') {
      if (this.envio.retiro() === null) throw new CarritoNoCheckouteable('La modalidad de envío elegida no está disponible');
      return 0;
    }
    const opciones = await this.envio.ejecutar(
      input.codigoPostal ?? '',
      lineas.map((l) => ({ productoId: l.juego_id, cantidad: l.cantidad })),
    );
    const opcion = opciones.find((o) => o.modalidad === input.modalidadEnvio);
    if (opcion === undefined) throw new CarritoNoCheckouteable('La modalidad de envío elegida no está disponible');
    return redondear2(opcion.costo);
  }

  /** A2 paso 4: correo al comprador (datos bancarios y número) y al Backoffice (validar en CU-32). */
  private async avisarTransferencia(
    repos: ReposCheckout,
    cuentaId: string,
    numero: string,
    total: number,
    datos: DatosTransferencia & { vigencia_horas: number },
  ): Promise<void> {
    const email = await repos.pedidos.correoDeCuenta(cuentaId);
    if (email !== null) {
      await repos.outbox.encolar({ tipo: 'pedido_transferencia', destinatario: email, payload: { numero, total, ...datos } });
    }
    for (const admin of await repos.pedidos.correosBackoffice()) {
      await repos.outbox.encolar({ tipo: 'transferencia_a_verificar', destinatario: admin, payload: { numero, total } });
    }
  }
}
