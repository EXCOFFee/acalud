import type { EstadoModeracion, FuenteVerificacion } from '../moderacion-resena';

export interface FiltroResenas {
  estado?: EstadoModeracion | undefined;
  fuente?: FuenteVerificacion | undefined;
  /** Título del juego (búsqueda parcial). */
  producto?: string | undefined;
  editorialId?: string | undefined;
  aval?: boolean | undefined;
  pagina: number;
  tamanio: number;
}

/** Paso 3: contadores rápidos. */
export interface ContadoresResenas {
  reportadas: number;
  publicadas: number;
  ocultas: number;
  conAval: number;
  /** V118: ocultadas automáticamente por datos de menores que todavía nadie revisó. */
  revisionMenores: number;
}

export interface ResenaFila {
  id: string;
  numero: number;
  fecha: Date;
  juego: string;
  editorial: string | null;
  autor: string;
  fuente: FuenteVerificacion;
  nivel: string;
  calificacion: number;
  extracto: string;
  estado: EstadoModeracion;
  aval: boolean;
  /** V118: oculta por un reporte de datos de menores, esperando la decisión de un admin. */
  revisionPendiente: boolean;
}

export interface ResenaDetalle {
  id: string;
  numero: number;
  creada: Date;
  editada: Date;
  juego: string;
  editorial: string | null;
  calificacion: number;
  nivel: string;
  comentario: string;
  autor: { nombre: string; email: string };
  fuente: FuenteVerificacion;
  /** b2c_order: orden que la respalda. */
  orden: { id: string; numero: string; estado: string } | null;
  /** b2b_ludoteca: escuela y estado de su suscripción más reciente. */
  institucion: { id: string; nombre: string; estadoSuscripcion: string | null } | null;
  estado: EstadoModeracion;
  aval: boolean;
  revisionPendiente: boolean;
  historial: { accion: string; fecha: Date; actor: string | null; datos: Record<string, unknown> }[];
}

export interface ResenaBloqueada {
  id: string;
  numero: number;
  estado: EstadoModeracion;
  fuente: FuenteVerificacion;
  institucionId: string | null;
  aval: boolean;
  revisionPendiente: boolean;
  juego: string;
  autorEmail: string;
}

export interface ModeracionResenasRepository {
  contadores(): Promise<ContadoresResenas>;
  listar(f: FiltroResenas): Promise<{ datos: ResenaFila[]; total: number }>;
  detalle(id: string): Promise<ResenaDetalle | null>;
  bloquear(id: string): Promise<ResenaBloqueada | null>;
  /** RN-35.1: pasar a `hidden` también revoca el aval, en el mismo UPDATE. */
  cambiarEstado(id: string, estado: EstadoModeracion): Promise<void>;
  cambiarAval(id: string, aval: boolean): Promise<void>;
  auditar(e: { accion: string; resenaId: string; actorId: string; antes: Record<string, unknown>; despues: Record<string, unknown> }): Promise<void>;
  /** Correo al autor (renderizado y encolado en la misma transacción). */
  avisarAutor(e: { destinatario: string; numero: number; juego: string; motivo: string }): Promise<void>;
}

/** Unit of Work de la moderación (ADR-002): commit total o rollback total (RNF-03). */
export interface UnidadDeTrabajoModeracion {
  transaccion<T>(fn: (repo: ModeracionResenasRepository) => Promise<T>): Promise<T>;
}

export const UOW_MODERACION = Symbol('UnidadDeTrabajoModeracion');
