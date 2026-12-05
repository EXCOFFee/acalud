import type { DatosFavorito, Favorito, FavoritoResumen } from '../favorito';

/** Puerto de favoritos (CU-09). */
export interface FavoritosRepository {
  /** A4: el juego existe, está activo y su editorial (si tiene) también lo está (coherente con CU-07). */
  productoDisponible(id: string): Promise<boolean>;
  /** A4: la editorial existe y está activa. */
  editorialDisponible(id: string): Promise<boolean>;
  /** A3: idempotente. Si ya estaba guardado devuelve el existente con `creado = false`. */
  crear(userId: string, datos: DatosFavorito): Promise<{ favorito: Favorito; creado: boolean }>;
  /** Paso 8: los favoritos del usuario, más recientes primero, con datos en vivo. */
  listarPropios(userId: string): Promise<FavoritoResumen[]>;
  /** A2: solo elimina si pertenece al usuario. `false` si no existe o es ajeno. */
  eliminar(userId: string, favoritoId: string): Promise<boolean>;
}

export const FAVORITOS_REPOSITORY = Symbol('FavoritosRepository');
