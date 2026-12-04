import type { EstadoTicket } from './admin-tickets.repository';
import type { EstadoSuscripcion } from './suscripcion.repository';

/** CU-34 (v2) A5 · Retiro, conciliación del Acta de Recupero (RN-11) y cierre de la suscripción. */
export type CondicionRecibida = 'intact' | 'incomplete' | 'damaged' | 'missing';

export interface FilaRecupero {
  ticketId: string;
  suscripcionId: string;
  institucion: string;
  estadoTicket: EstadoTicket;
  estadoSuscripcion: EstadoSuscripcion;
  fechaRetiro: string | null;
  verificados: number;
  total: number;
}

export interface ItemActa {
  id: string;
  ejemplarId: string;
  codigo: string;
  titulo: string;
  condicionRecibida: CondicionRecibida | null;
  cargo: number;
  notas: string | null;
  verificadoEn: Date | null;
}

export interface DetalleRecupero extends FilaRecupero {
  numeroPresupuesto: number;
  items: ItemActa[];
  /** RN-11: ejemplares todavía vinculados a la suscripción. */
  ejemplaresVinculados: number;
}

export interface AdminRecuperosRepository {
  listar(f: { estado: EstadoTicket | null; pagina: number; tamanio: number }): Promise<{ filas: FilaRecupero[]; total: number }>;
  detalle(ticketId: string): Promise<DetalleRecupero | null>;
  /** Paso de coordinación: ticket in_progress con la fecha y suscripción retrieving. */
  coordinar(ticketId: string, suscripcionId: string, fecha: string): Promise<void>;
  bloquearItem(ticketId: string, itemId: string): Promise<{ id: string; ejemplarId: string; verificado: boolean } | null>;
  verificarItem(itemId: string, d: { condicion: CondicionRecibida; cargo: number; notas: string | null }): Promise<void>;
  /** Desvincula el ejemplar según cómo llegó (RN-34.1; faltante → lost + retired, V4). */
  liberarEjemplar(ejemplarId: string, condicion: CondicionRecibida): Promise<void>;
  /** RN-11: ítems sin verificar y ejemplares todavía vinculados. */
  pendientes(ticketId: string, suscripcionId: string): Promise<{ items: number; ejemplares: number }>;
  /** Cierre: ticket closed + suscripción closed (trg_subscriptions_validate_close es la última barrera). */
  cerrar(ticketId: string, suscripcionId: string): Promise<void>;
}
