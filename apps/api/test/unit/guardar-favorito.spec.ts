import { describe, expect, it } from 'vitest';
import { GuardarFavorito } from '../../src/modules/catalogo/application/guardar-favorito';
import { ElementoFavoritoNoEncontrado } from '../../src/modules/catalogo/domain/errores';
import { puedeAgregarseAlCarrito } from '../../src/modules/catalogo/domain/favorito';
import type { Favorito } from '../../src/modules/catalogo/domain/favorito';
import type { FavoritosRepository } from '../../src/modules/catalogo/domain/ports/favoritos.repository';

const fav: Favorito = { id: 'f', userId: 'u', productId: 'p', editorialPartnerId: null, createdAt: new Date() };

function repo(c: Partial<FavoritosRepository> = {}): FavoritosRepository {
  return {
    productoDisponible: async () => true,
    editorialDisponible: async () => true,
    crear: async () => ({ favorito: fav, creado: true }),
    listarPropios: async () => [],
    eliminar: async () => true,
    ...c,
  };
}

describe('CU-09 · guardar favorito', () => {
  it('valida el destino según su tipo y no escribe si no está disponible (A4)', async () => {
    let escrituras = 0;
    const r = repo({ productoDisponible: async () => false, crear: async () => (escrituras++, { favorito: fav, creado: true }) });
    await expect(new GuardarFavorito(r).ejecutar({ userId: 'u', productId: 'p', editorialPartnerId: null })).rejects.toBeInstanceOf(ElementoFavoritoNoEncontrado);
    expect(escrituras).toBe(0);
    const e = repo({ editorialDisponible: async () => false });
    await expect(new GuardarFavorito(e).ejecutar({ userId: 'u', productId: null, editorialPartnerId: 'e' })).rejects.toBeInstanceOf(ElementoFavoritoNoEncontrado);
  });

  it('A3: lo ya guardado vuelve como existente, sin error', async () => {
    const r = repo({ crear: async () => ({ favorito: fav, creado: false }) });
    expect(await new GuardarFavorito(r).ejecutar({ userId: 'u', productId: 'p', editorialPartnerId: null })).toEqual({ favorito: fav, creado: false });
  });

  it('paso 8: solo un juego disponible y con stock se agrega al carrito', () => {
    expect(puedeAgregarseAlCarrito({ tipo: 'product', disponible: true, stock: 3 })).toBe(true);
    expect(puedeAgregarseAlCarrito({ tipo: 'product', disponible: true, stock: 0 })).toBe(false);
    expect(puedeAgregarseAlCarrito({ tipo: 'product', disponible: false, stock: 3 })).toBe(false);
    expect(puedeAgregarseAlCarrito({ tipo: 'editorial_partner', disponible: true, stock: null })).toBe(false);
  });
});
