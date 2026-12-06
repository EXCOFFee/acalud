import type { EstadoPedido, MedioPago, ModalidadEnvio } from '../pedido';

/** CU-13 paso 3: filtros del historial. Fechas YYYY-MM-DD (día argentino, ambas inclusivas). */
export interface FiltroHistorial {
  estado?: EstadoPedido | undefined;
  desde?: string | undefined;
  hasta?: string | undefined;
  /** Número de orden o título de un juego comprado. */
  q?: string | undefined;
  orden_por?: 'created_at' | 'total_amount' | undefined;
  orden_dir?: 'asc' | 'desc' | undefined;
  pagina?: number | undefined;
  limite?: number | undefined;
}

export interface OrdenHistorial {
  id: string;
  numero: string;
  fecha: Date;
  total: number;
  estado: EstadoPedido;
  tracking_code: string | null;
  medio_pago: MedioPago;
  /** Unidades compradas en la orden. */
  cantidad_productos: number;
  /** Transferencia con comprobante adjunto (paso 3: "En revisión de transferencia"). */
  comprobante_cargado: boolean;
}

export interface ResultadoPaginado<T> {
  items: T[];
  total_items: number;
  total_paginas: number;
  pagina_actual: number;
}

export interface LineaDetalleHistorial {
  juego_id: string;
  nombre: string;
  imagen_url: string | null;
  editorial: string | null;
  cantidad: number;
  /** RN-13.3: precio YA con el descuento por volumen, congelado al comprar. */
  precio_unitario: number;
  descuento_pct: number;
  subtotal: number;
  /** A6: false si el juego fue dado de baja; se conservan sus datos pero no hay ficha a la que ir. */
  disponible: boolean;
  /** RN-06: orden confirmada y sin reseña previa del usuario sobre este juego. */
  puede_resenar: boolean;
}

export interface DetalleOrdenHistorial {
  id: string;
  numero: string;
  fecha: Date;
  estado: EstadoPedido;
  /** Importes congelados de la orden (RN-13.3). */
  subtotal: number;
  descuento_total: number;
  envio_costo: number;
  total: number;
  tracking_code: string | null;
  medio_pago: MedioPago;
  modalidad_envio: ModalidadEnvio;
  comprobante_cargado: boolean;
  domicilio: {
    calle: string | null;
    numero: string | null;
    localidad: string | null;
    provincia: string | null;
    codigo_postal: string | null;
  };
  lineas: LineaDetalleHistorial[];
}

export interface HistorialRepository {
  listar(usuarioId: string, filtro: FiltroHistorial): Promise<ResultadoPaginado<OrdenHistorial>>;
  detalle(usuarioId: string, ordenId: string): Promise<DetalleOrdenHistorial | null>;
  /** Ruta privada del comprobante de transferencia de una orden propia; null si no existe o no tiene. */
  rutaComprobante(usuarioId: string, ordenId: string): Promise<string | null>;
}
