/** CU-19 (v2) · Solicitudes de servicio de la ludoteca: mantenimiento, reposición y jornadas especiales. */
export type TipoSolicitud = 'maintenance' | 'replacement' | 'special_workshop';
export type EstadoTicket = 'open' | 'scheduled' | 'in_progress' | 'resolved' | 'closed';

export interface EjemplarParaServicio {
  id: string;
  codigo: string;
  titulo: string;
  condicion: string;
  ubicacion: string;
  /** A4: ticket de mantenimiento o reposición activo sobre el ejemplar. */
  ticketActivo: { numero: number; estado: EstadoTicket } | null;
}

/** A2 / V5: cupo de jornadas del período de facturación vigente. */
export interface CupoJornadas {
  incluidas: number;
  /** Jornadas pedidas dentro de cupo en el período (por fecha del pedido, decisión 2026-12-05). */
  usadas: number;
  periodo: { desde: string; hasta: string };
}

export interface EjemplarBloqueado {
  id: string;
  suscripcionId: string | null;
  codigo: string;
  titulo: string;
  condicion: string;
  ubicacion: string;
}

export interface TicketDeEscuela {
  id: string;
  numero: number;
  tipo: TipoSolicitud | 'retrieval';
  estado: EstadoTicket;
  descripcion: string;
  fecha: string | null;
  fueraDeCupo: boolean;
  ejemplar: { codigo: string; titulo: string } | null;
  notasResolucion: string | null;
  creado: Date;
}

export interface SolicitudesServicioRepository {
  /** Paso 5: ejemplares de la suscripción, con su ticket activo si lo tienen. */
  ejemplares(suscripcionId: string): Promise<EjemplarParaServicio[]>;
  /** Paso 3 / A2: cupo pactado y jornadas usadas en el período vigente. */
  cupo(suscripcionId: string): Promise<CupoJornadas>;
  /** Paso 9 (RNF-03): el ejemplar bloqueado (FOR UPDATE). */
  bloquearEjemplar(id: string): Promise<EjemplarBloqueado | null>;
  /** Paso 9 / A4: ticket activo de mantenimiento o reposición sobre el ejemplar. */
  ticketActivo(ejemplarId: string): Promise<{ numero: number; estado: EstadoTicket } | null>;
  /**
   * Paso 10: el ticket. null si la base lo rechaza por el índice único de ticket activo
   * (RN-19.3, dos envíos simultáneos): el caso de uso informa A4.
   */
  crear(t: {
    suscripcionId: string;
    miembroId: string;
    ejemplarId: string | null;
    tipo: TipoSolicitud;
    descripcion: string;
    fecha: string | null;
    fueraDeCupo: boolean;
  }): Promise<{ id: string; numero: number } | null>;
  /** Paso 10: condición del ejemplar (sigue en la escuela, RN-19.2). */
  cambiarCondicion(ejemplarId: string, condicion: 'incomplete' | 'damaged'): Promise<void>;
  /** Paso 12: tickets de la escuela, los más recientes primero. */
  ticketsDeEscuela(institucionId: string): Promise<TicketDeEscuela[]>;
}
