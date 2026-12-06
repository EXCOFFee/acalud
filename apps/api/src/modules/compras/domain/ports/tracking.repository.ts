import type { EstadoPedido, ModalidadEnvio } from '../pedido';

/** Datos de la orden necesarios para autorizar y armar el seguimiento (CU-14 paso 3). */
export interface OrdenParaTracking {
  id: string;
  numero: string;
  estado: EstadoPedido;
  modalidad: ModalidadEnvio;
  trackingCode: string | null;
  domicilio: { calle: string | null; numero: string | null; localidad: string | null; provincia: string | null; codigoPostal: string | null };
  creadaEn: Date;
  actualizadaEn: Date;
}

/** Fecha de un hito interno, tomada de `audit_log`. */
export interface HitoAuditado {
  accion: string;
  fecha: Date;
}

/** Fila de `order_tracking_events` ya persistida. */
export interface EventoTrackingCacheado {
  estado: string;
  ubicacion: string | null;
  descripcion: string;
  fecha: Date | null;
  fetchedAt: Date;
}

export interface NuevoEventoTracking {
  estado: string;
  ubicacion: string | null;
  descripcion: string;
  fecha: Date | null;
}

export interface TrackingRepository {
  /** null si la orden no existe o no pertenece al usuario (RN-14.1). */
  buscarOrdenPropia(usuarioId: string, ordenId: string): Promise<OrdenParaTracking | null>;
  /** Eventos de auditoría que marcan los hitos internos de la orden (pago, preparación, despacho, entrega, cancelación). */
  hitosAuditados(ordenId: string): Promise<HitoAuditado[]>;
  /** Cronología ascendente (más antiguo primero) de la última consulta cacheada (RNF-05). */
  obtenerEventosCacheados(ordenId: string): Promise<EventoTrackingCacheado[]>;
  /** Reemplaza el snapshot cacheado: el proveedor devuelve la cronología completa en cada consulta. */
  reemplazarEventos(ordenId: string, eventos: NuevoEventoTracking[]): Promise<void>;
}
