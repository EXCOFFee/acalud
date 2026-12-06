/**
 * Estados de la orden (CU-12, CU-13, CU-32). v2 (RN-12.3): el stock se reserva al crear la orden
 * `pending`; un pago de Mercado Pago rechazado la pasa a `cancelled` y devuelve ese stock (A4).
 * `preparing` (0031) lo asigna el Backoffice (CU-32, RN-32.1). `under_review` queda para un pago
 * cuyo monto no coincide con el de la orden (V26, V52).
 */
export type EstadoPedido =
  | 'pending'
  | 'paid'
  | 'preparing'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'under_review';

/** Correo (CU-11) o retiro sin costo en el punto Acalud (V49, V53). */
export type ModalidadEnvio = 'home_delivery' | 'branch_pickup' | 'acalud_pickup';

/** CU-12 paso 3 (Paso 2 del checkout). */
export type MedioPago = 'mercado_pago' | 'bank_transfer';

export interface Domicilio {
  calle: string;
  numero: string;
  codigo_postal: string;
  provincia: string;
  localidad: string;
}

/** Línea del pedido ya congelada (RN-12.2: snapshot inmutable). */
export interface LineaPedido {
  juego_id: string;
  nombre_snapshot: string;
  cantidad: number;
  precio_unitario_snapshot: number;
  descuento_pct_snapshot: number;
}

/** CU-24 RN-007: facturación a nombre de la institución (solo órdenes B2B heredadas de v1). */
export interface DatosFacturacion {
  razon_social: string;
  cuit: string;
}

/** Datos para crear la orden B2C `pending` con su snapshot (server-side, RN-12.1). */
export interface NuevoPedido {
  cuenta_id: string;
  medio_pago: MedioPago;
  /** null en el retiro por el punto Acalud: no hay domicilio de entrega. */
  domicilio_snapshot: Domicilio | null;
  envio_modalidad: ModalidadEnvio;
  envio_costo: number;
  /** RN-12.2 / RN-13.3: subtotal bruto y descuento por volumen, congelados en la orden. */
  subtotal: number;
  descuento_total: number;
  monto_total: number;
  lineas: LineaPedido[];
}

/** Pedido cargado con lo necesario para procesar el pago (CU-12 paso 9). */
export interface PedidoParaPago {
  id: string;
  numero: string;
  estado: EstadoPedido;
  monto_total: number;
  email: string;
  /** Órdenes B2B heredadas de v1 (order_type='b2b'); null = personal. */
  institution_id: string | null;
  lineas: { juego_id: string; cantidad: number }[];
}

/** Resultado de procesar una notificación de pago. Cruza la API en la respuesta del webhook. */
export type ResultadoPago =
  | 'paid'
  | 'pending'
  | 'cancelled'
  | 'rejected'
  | 'under_review'
  | 'already_processed'
  | 'order_not_found';
