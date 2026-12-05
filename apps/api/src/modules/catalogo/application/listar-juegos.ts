import { FiltroCatalogoInvalido } from '../domain/errores';
import { type FiltroCatalogo, type JuegoResumen, validarFiltro } from '../domain/juego';
import type { CatalogoRepository } from '../domain/ports/catalogo.repository';

export interface ListadoJuegos {
  datos: JuegoResumen[];
  paginacion: { pagina: number; tamanio: number; total: number };
}

/** CU-07 · pasos 4–5: búsqueda, filtros combinables y orden, paginado. A6 antes de consultar. */
export class ListarJuegos {
  constructor(private readonly repo: CatalogoRepository) {}

  async ejecutar(filtro: FiltroCatalogo): Promise<ListadoJuegos> {
    const errores = validarFiltro(filtro);
    if (errores.length > 0) throw new FiltroCatalogoInvalido(errores);
    const { datos, total } = await this.repo.listarPublicados(filtro);
    return { datos, paginacion: { pagina: filtro.pagina, tamanio: filtro.tamanio, total } };
  }
}
