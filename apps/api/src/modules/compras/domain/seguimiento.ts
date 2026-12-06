import type { EstadoPedido, ModalidadEnvio } from './pedido';

/** Un movimiento informado por el correo (CU-14 bloque 3). */
export interface EventoSeguimiento {
  estado: string;
  ubicacion: string | null;
  descripcion: string;
  fecha: string | null; // ISO 8601
}

/** Hitos de la línea de progreso de Acalud (CU-14 bloque 1). `fecha` es null si todavía no ocurrió o no quedó registrado. */
export type ClaveHito = 'creado' | 'pagado' | 'preparacion' | 'despachado' | 'entregado';
export interface HitoSeguimiento {
  clave: ClaveHito;
  fecha: string | null;
}

/**
 * Resultado de la consulta al correo (CU-14 bloque 3 y A5):
 * - `ok`: hay movimientos (frescos o, con `desde_cache`, el último estado conocido);
 * - `sin_eventos`: el correo todavía no publicó el primer escaneo;
 * - `no_disponible`: caída o timeout del correo y sin nada guardado (RN-14.4);
 * - `no_aplica`: la orden no pasa por el correo (sin despachar, retiro, cancelada).
 */
export type EstadoMovimientos = 'ok' | 'sin_eventos' | 'no_disponible' | 'no_aplica';

export interface MovimientosSeguimiento {
  estado: EstadoMovimientos;
  estado_actual: string | null;
  /** Cronología inversa: el evento más reciente primero. */
  eventos: EventoSeguimiento[];
  fecha_estimada_entrega: string | null;
  desde_cache: boolean;
  ultima_actualizacion: string | null;
}

export interface DespachoSeguimiento {
  operador: string;
  tracking_code: string | null;
  /** Portal oficial del correo, respaldo ante una caída del servicio de consulta. */
  enlace_oficial: string;
  direccion_destino: string | null;
}

export interface RetiroSeguimiento {
  direccion: string | null;
  horario: string | null;
  /** Lo que el comprador presenta al retirar. */
  codigo_orden: string;
}

/** CU-14 · pantalla de seguimiento. Siempre se arma, aunque el correo falle (RN-14.4). */
export interface SeguimientoPedido {
  numero: string;
  estado: EstadoPedido;
  modalidad_envio: ModalidadEnvio;
  hitos: HitoSeguimiento[];
  cancelado_en: string | null;
  /** Mensaje informativo según el estado (A2, A5). */
  mensaje: string | null;
  despacho: DespachoSeguimiento | null;
  retiro: RetiroSeguimiento | null;
  movimientos: MovimientosSeguimiento;
}
