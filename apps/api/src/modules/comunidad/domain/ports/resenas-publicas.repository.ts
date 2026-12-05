import type { MotivoReporte, ResenaPublica } from '../resena-publica';

export interface ResenasPublicasRepository {
  juegoActivo(productoId: string): Promise<boolean>;
  listar(productoId: string, pagina: number, tamanio: number, usuarioId: string | null): Promise<{ datos: ResenaPublica[]; total: number }>;
}

export interface ReportesRepository {
  /** Bloquea la reseña si está visible en la vidriera (estado y juego activo); si no, `null`. */
  bloquearVisible(resenaId: string): Promise<{ estado: 'published' | 'flagged' } | null>;
  /** `false` si el usuario ya la había reportado (V7). */
  registrarReporte(resenaId: string, usuarioId: string): Promise<boolean>;
  marcarReportada(resenaId: string): Promise<void>;
  auditar(e: { resenaId: string; actorId: string; antes: string; motivo: MotivoReporte; detalle: string | null }): Promise<void>;
}

export interface UnidadDeTrabajoReportes {
  transaccion<T>(fn: (repo: ReportesRepository) => Promise<T>): Promise<T>;
}

export const RESENAS_PUBLICAS_REPOSITORY = Symbol('ResenasPublicasRepository');
export const UOW_REPORTES = Symbol('UnidadDeTrabajoReportes');
