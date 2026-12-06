import type { EstadoModeracion, FuenteVerificacion } from '../moderacion-resena';
import type { MiResena, NivelAplicable, Respaldo } from '../resena-verificada';

export interface JuegoAResenar {
  id: string;
  nombre: string;
  imagen_url: string | null;
  editorial: string | null;
}

export interface ResenaPropiaBloqueada {
  id: string;
  numero: number;
  fuente: FuenteVerificacion;
  estado: EstadoModeracion;
  aval: boolean;
  calificacion: number;
  nivelId: string;
  comentario: string;
}

/** Lecturas de CU-15: fuera de la transacción para armar el formulario y dentro para revalidar. */
export interface ResenasVerificadasRepository {
  /** Juego visible en la tienda (activo y de editorial activa); null si no. */
  juego(productoId: string): Promise<JuegoAResenar | null>;
  nombreAutor(usuarioId: string): Promise<string>;
  /** RN-06 + V6: la compra B2C confirmada más reciente y las escuelas donde el docente usó el juego. */
  respaldos(usuarioId: string, productoId: string): Promise<Respaldo[]>;
  miResena(usuarioId: string, productoId: string): Promise<MiResena | null>;
  niveles(): Promise<NivelAplicable[]>;
}

export interface ReposResenaVerificada extends ResenasVerificadasRepository {
  bloquearPropia(usuarioId: string, productoId: string): Promise<ResenaPropiaBloqueada | null>;
  /** null si (user_id, product_id) ya existía: la restricción UNIQUE ganó una carrera (A6). */
  insertar(e: { usuarioId: string; productoId: string; respaldo: Respaldo; calificacion: number; nivelId: string; comentario: string }): Promise<{ id: string; numero: number } | null>;
  actualizar(id: string, e: { calificacion: number; nivelId: string; comentario: string; quitarAval: boolean }): Promise<void>;
  auditar(e: { accion: 'review_published' | 'review_updated'; resenaId: string; actorId: string; antes: Record<string, unknown> | null; despues: Record<string, unknown> }): Promise<void>;
  /** A3 + V6: una reseña con Aval que se edita lo pierde y se avisa al Backoffice para revisarla en CU-35. */
  avisarBackofficeAvalPerdido(e: { numero: number; juego: string }): Promise<void>;
}

export interface UnidadDeTrabajoResenaVerificada {
  transaccion<T>(fn: (repos: ReposResenaVerificada) => Promise<T>): Promise<T>;
}

export const RESENAS_VERIFICADAS_REPOSITORY = Symbol('ResenasVerificadasRepository');
export const UOW_RESENA_VERIFICADA = Symbol('UnidadDeTrabajoResenaVerificada');
