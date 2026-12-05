import { JuegoNoEncontrado } from '../domain/errores';
import { type FiltrosDisponibles, type JuegoDetalle, type JuegoResumen, MAX_SIMILARES } from '../domain/juego';
import type { CatalogoRepository } from '../domain/ports/catalogo.repository';

/** CU-07 · paso 7: ficha de un juego activo. A4: inexistente o dado de baja → 404. */
export class VerJuego {
  constructor(private readonly repo: CatalogoRepository) {}

  async ejecutar(id: string): Promise<JuegoDetalle> {
    const juego = await this.repo.verPublicado(id);
    if (juego === null) throw new JuegoNoEncontrado();
    return juego;
  }
}

/** CU-07 · A4 / V39: sugerencias para la pantalla de "juego no disponible". */
export class VerJuegosSimilares {
  constructor(private readonly repo: CatalogoRepository) {}

  ejecutar(id: string): Promise<JuegoResumen[]> {
    return this.repo.similares(id, MAX_SIMILARES);
  }
}

/** CU-07 · paso 2 (catálogos maestros) y A2 (perfil docente, solo con sesión). */
export class VerFiltrosCatalogo {
  constructor(private readonly repo: CatalogoRepository) {}

  async ejecutar(usuarioId: string | null): Promise<FiltrosDisponibles> {
    const base = await this.repo.filtros();
    if (usuarioId === null) return { ...base, perfil_docente: null };
    const perfil = await this.repo.perfilDocente(usuarioId);
    const vacio = perfil.niveles.length === 0 && perfil.materias.length === 0;
    return { ...base, perfil_docente: vacio ? null : perfil };
  }
}
