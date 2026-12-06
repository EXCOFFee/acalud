import type { LineaConJuego } from '../carrito';
import type { EstadoPedido, MedioPago, NuevoPedido, PedidoParaPago } from '../pedido';
import type { AdminOrdenesRepository } from './admin-ordenes.repository';

export interface PedidoRepositorio {
  /** Crea la orden B2C `pending` + líneas snapshot (CU-12 paso 6). */
  crear(datos: NuevoPedido): Promise<{ id: string; numero: string }>;
  buscarParaPago(pedidoId: string): Promise<PedidoParaPago | null>;
  /**
   * Transición con guard `WHERE estado = origen`; false si no aplicó (0 filas). `paymentIdMp`
   * (CU-12 paso 9, `payment_external_id`) se persiste junto con la transición.
   */
  transicionar(
    pedidoId: string,
    origen: EstadoPedido,
    destino: EstadoPedido,
    paymentIdMp?: string,
  ): Promise<boolean>;
  /** CU-12 A6: pago pendiente de acreditación → se guarda su id y la orden sigue `pending`. */
  guardarPagoPendiente(pedidoId: string, paymentIdMp: string): Promise<void>;
  /** CU-12 paso 7: guarda el id de la preferencia de pago creada en Mercado Pago. */
  guardarPreferencia(pedidoId: string, preferenciaId: string): Promise<void>;
  correoDeCuenta(cuentaId: string): Promise<string | null>;
  /** Correos de los administradores (CU-12 A2: aviso al Backoffice para validar la transferencia). */
  correosBackoffice(): Promise<string[]>;
  /** Orden propia bloqueada (FOR UPDATE), para adjuntar el comprobante (CU-12 A2 / CU-13 A3). */
  bloquearPropia(
    pedidoId: string,
    cuentaId: string,
  ): Promise<{ id: string; numero: string; estado: EstadoPedido; medio: MedioPago; comprobante: string | null } | null>;
  guardarComprobante(pedidoId: string, ruta: string): Promise<void>;
}

export interface StockRepositorio {
  /** Decremento condicional atómico (`WHERE stock >= n`); false si no alcanza (Lost Update). */
  decrementar(juegoId: string, cantidad: number): Promise<boolean>;
  /** Asienta el movimiento de kardex (append-only) de una venta. */
  movimientoVenta(juegoId: string, cantidad: number, referencia: string): Promise<void>;
  /** true si el kardex ya registró la venta de esta orden (v2 reserva al crear; v1 al pagar). */
  ventaRegistrada(referencia: string): Promise<boolean>;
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
  /** Carrito personal de la cuenta con sus líneas + datos de juego (sin bloquear). */
  leer(cuentaId: string): Promise<LineaConJuego[]>;
  /**
   * CU-12 paso 6 / RNF-03: las mismas líneas con las filas de `products` bloqueadas (FOR UPDATE),
   * en orden de id para no generar interbloqueos. Incluye juegos inactivos (`activo: false`).
   */
  leerBloqueando(cuentaId: string): Promise<LineaConJuego[]>;
  /** Vacía el carrito personal de la cuenta (CU-12 paso 6). */
  vaciarDeCuenta(cuentaId: string): Promise<void>;
}

/**
 * CU-24/D-32: al confirmarse el pago de una orden B2B heredada de v1, acumula lo comprado en el
 * inventario institucional (SQL directo dentro de la misma transacción de `ProcesarPago`).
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

/** RNF-06: evento de auditoría de una orden (`entity_type = 'orders'`). */
export interface EventoAuditoriaOrden {
  tipo: string;
  sujetoId: string;
  datos?: Record<string, unknown>;
  /** null cuando lo dispara el sistema (webhook). */
  actorId?: string | null;
  /** v2: 'b2c' en el checkout y los pagos (CU-12). Sin él, eventos heredados de v1. */
  modulo?: 'b2c' | null;
}

export interface AuditoriaCheckout {
  registrar(evento: EventoAuditoriaOrden): Promise<void>;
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
  /** CU-32: Backoffice de órdenes B2C (también restituye stock por kardex, A4). */
  adminOrdenes: AdminOrdenesRepository;
}

export interface UnidadDeTrabajoCompras {
  transaccion<T>(fn: (repos: ReposCheckout) => Promise<T>): Promise<T>;
}

export const UNIDAD_DE_TRABAJO_COMPRAS = Symbol('UnidadDeTrabajoCompras');
