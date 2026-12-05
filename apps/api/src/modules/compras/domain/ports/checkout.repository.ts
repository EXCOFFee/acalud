import type { LineaConJuego } from '../carrito';
import type { EstadoPedido, NuevoPedido, PedidoParaPago } from '../pedido';
import type { AdminOrdenesRepository } from './admin-ordenes.repository';

export interface PedidoRepositorio {
  /** Crea el pedido pendiente_pago + líneas snapshot. Lanza si ya hay uno pendiente por carrito. */
  crear(datos: NuevoPedido): Promise<{ id: string; numero: string }>;
  buscarParaPago(pedidoId: string): Promise<PedidoParaPago | null>;
  /**
   * Transición con guard `WHERE estado = origen`; false si no aplicó (0 filas). `paymentIdMp`
   * (CU-12, poscondición "se guarda el payment_id_mp") se persiste junto con la transición a
   * `paid`; se ignora en cualquier otra transición.
   */
  transicionar(
    pedidoId: string,
    origen: EstadoPedido,
    destino: EstadoPedido,
    paymentIdMp?: string,
  ): Promise<boolean>;
  /** CU-12 (paso 14): guarda el id de la preferencia de pago creada en Mercado Pago. */
  guardarPreferencia(pedidoId: string, preferenciaId: string): Promise<void>;
}

export interface StockRepositorio {
  /** Decremento condicional atómico (`WHERE stock >= n`); false si no alcanza (Lost Update). */
  decrementar(juegoId: string, cantidad: number): Promise<boolean>;
  /** Asienta el movimiento de kardex (append-only) de una venta. */
  movimientoVenta(juegoId: string, cantidad: number, referencia: string): Promise<void>;
}

export interface PagoRepositorio {
  /** Registra el pago; false si el `payment_id` ya existía (idempotencia del webhook, UNIQUE). */
  registrar(datos: {
    paymentId: string;
    pedidoId: string;
    estadoMp: string;
    monto: number;
    payload: Record<string, unknown>;
  }): Promise<boolean>;
}

export interface CarritoCheckout {
  /** Carrito de (cuenta, contexto) con sus líneas + datos de juego para el snapshot. */
  leer(
    cuentaId: string,
    contexto: string | null,
  ): Promise<{ carritoId: string; lineas: LineaConJuego[] }>;
  vaciar(carritoId: string): Promise<void>;
  /** CU-24 RN-001/A1/A3: mismo chequeo que en el carrito, dentro de la transacción de checkout. */
  esEncargadoActivo(userId: string, institutionId: string): Promise<boolean>;
  /** CU-24 RN-007: razón social + CUIT de la institución para el snapshot de facturación. */
  datosFacturacion(institutionId: string): Promise<{ razonSocial: string; cuit: string } | null>;
}

/**
 * CU-24/D-32: al confirmarse el pago de una orden B2B, acumula lo comprado en el inventario
 * institucional (SQL directo dentro de la misma transacción de `ProcesarPago`, mismo precedente
 * que `institucional` leyendo `orders`/`order_items`).
 */
export interface InventarioInstitucionalCheckout {
  sumarComprado(institutionId: string, productId: string, cantidad: number): Promise<void>;
}

export interface OutboxCheckout {
  encolar(email: {
    tipo: string;
    destinatario: string;
    payload: Record<string, unknown>;
  }): Promise<void>;
}

export interface AuditoriaCheckout {
  registrar(evento: {
    tipo: string;
    sujetoId: string;
    datos?: Record<string, unknown>;
  }): Promise<void>;
}

/** Repos ligados a una transacción (UoW de Compras, ADR-002). */
export interface ReposCheckout {
  pedidos: PedidoRepositorio;
  stock: StockRepositorio;
  pagos: PagoRepositorio;
  carrito: CarritoCheckout;
  inventarioInstitucional: InventarioInstitucionalCheckout;
  outbox: OutboxCheckout;
  auditoria: AuditoriaCheckout;
  /** CU-32: Backoffice de órdenes B2C. */
  adminOrdenes: AdminOrdenesRepository;
}

export interface UnidadDeTrabajoCompras {
  transaccion<T>(fn: (repos: ReposCheckout) => Promise<T>): Promise<T>;
}

export const UNIDAD_DE_TRABAJO_COMPRAS = Symbol('UnidadDeTrabajoCompras');
