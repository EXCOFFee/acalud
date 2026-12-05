import { ElementoFavoritoNoEncontrado } from '../domain/errores';
import { type DatosFavorito, type Favorito } from '../domain/favorito';
import type { FavoritosRepository } from '../domain/ports/favoritos.repository';

export interface GuardarFavoritoInput extends DatosFavorito {
  userId: string;
}

/**
 * CU-09 · pasos 4–6 y A3/A4. La sesión ya la exige `AuthGuard`; que haya exactamente un destino lo
 * valida el borde (Zod) y, en última instancia, `chk_favorites_xor_target`.
 */
export class GuardarFavorito {
  constructor(private readonly repo: FavoritosRepository) {}

  async ejecutar(input: GuardarFavoritoInput): Promise<{ favorito: Favorito; creado: boolean }> {
    const disponible =
      input.productId !== null
        ? await this.repo.productoDisponible(input.productId)
        : await this.repo.editorialDisponible(input.editorialPartnerId!);
    if (!disponible) throw new ElementoFavoritoNoEncontrado(); // A4
    // A3: el duplicado lo resuelve la base (índice único + ON CONFLICT), sin carrera.
    return this.repo.crear(input.userId, input);
  }
}
