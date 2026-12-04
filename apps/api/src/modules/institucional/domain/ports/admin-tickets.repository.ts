/** CU-34 (v2) · Tickets de servicio (A3 mantenimiento/reposición, A4 jornadas, A5 recupero). */
export type TipoTicket = 'maintenance' | 'replacement' | 'special_workshop' | 'retrieval';
export type EstadoTicket = 'open' | 'scheduled' | 'in_progress' | 'resolved' | 'closed';

export interface FiltroTickets {
  tipo: TipoTicket | null;
  estado: EstadoTicket | null;
  /** Por defecto la bandeja de tickets excluye los de recupero (tienen su propia pestaña). */
  incluirRecupero: boolean;
  pagina: number;
  tamanio: number;
}

export interface FilaTicket {
  id: string;
  tipo: TipoTicket;
  estado: EstadoTicket;
  institucion: string;
  suscripcionId: string;
  codigoEjemplar: string | null;
  tituloEjemplar: string | null;
  descripcion: string;
  fechaAgendada: string | null;
  fueraDeCupo: boolean;
  creadoEn: Date;
}

export interface DetalleTicket extends FilaTicket {
  notasResolucion: string | null;
  ejemplar: { id: string; codigo: string; productoId: string; titulo: string; ubicacion: string; condicion: string; suscripcionId: string | null } | null;
  /** A3 reposición: ejemplares del mismo juego en depósito e intactos (FIFO). */
  reemplazosDisponibles: { id: string; codigo: string }[];
}

export interface TicketBloqueado {
  id: string;
  tipo: TipoTicket;
  estado: EstadoTicket;
  suscripcionId: string;
  ejemplarId: string | null;
  institucion: string;
}

export interface AdminTicketsRepository {
  listar(f: FiltroTickets): Promise<{ filas: FilaTicket[]; total: number }>;
  detalle(id: string): Promise<DetalleTicket | null>;
  bloquear(id: string): Promise<TicketBloqueado | null>;
  agendar(id: string, fecha: string): Promise<void>;
  cambiarEstado(id: string, estado: EstadoTicket): Promise<void>;
  resolver(id: string, estado: 'resolved' | 'closed', notas: string): Promise<void>;
  /** A3: el ejemplar sale de la escuela a mantenimiento (sin suscripción, RN-34.1). */
  retirarAMantenimiento(ejemplarId: string): Promise<void>;
  /** A3: el ejemplar reparado vuelve a la escuela, intacto. */
  reingresarReparado(ejemplarId: string, suscripcionId: string): Promise<void>;
}
