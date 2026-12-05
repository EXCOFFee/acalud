import type { FiltroCatalogo, FiltrosDisponibles, JuegoDetalle, JuegoResumen, PaginaJuegos } from '../juego';

/** Puerto de lectura del catálogo público (CU-07). Solo consultas: no modifica registros. */
export interface CatalogoRepository {
  listarPublicados(filtro: FiltroCatalogo): Promise<PaginaJuegos>;
  verPublicado(id: string): Promise<JuegoDetalle | null>;
  /** A4 / V39: activos que comparten nivel o materia con `id`; si `id` no existe, los recomendados. */
  similares(id: string, limite: number): Promise<JuegoResumen[]>;
  filtros(): Promise<Omit<FiltrosDisponibles, 'perfil_docente'>>;
  perfilDocente(usuarioId: string): Promise<{ niveles: string[]; materias: string[] }>;
}

export const CATALOGO_REPOSITORY = Symbol('CatalogoRepository');
