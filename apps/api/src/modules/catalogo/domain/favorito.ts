/**
 * CU-09 (v2) · Gestionar Favoritos. Solo juegos físicos y editoriales aliadas (RN-09.1): los
 * recursos descargables pasaron a Fase 2.
 */
export type TipoFavorito = 'product' | 'editorial_partner';

export const MENSAJE_NO_DISPONIBLE = 'Este elemento ya no se encuentra disponible en el catálogo.';

/** RN-09.2: exactamente uno de los dos no es nulo (CHECK `chk_favorites_xor_target` en la base). */
export interface DatosFavorito {
  productId: string | null;
  editorialPartnerId: string | null;
}

export interface Favorito {
  id: string;
  userId: string;
  productId: string | null;
  editorialPartnerId: string | null;
  createdAt: Date;
}

/**
 * Fila de "Mis Favoritos" (paso 8). Precio, stock y disponibilidad se leen en vivo de `products` y
 * `editorial_partners`: no se guardan copias (RN-09.5).
 */
export interface FavoritoResumen {
  id: string;
  tipo: TipoFavorito;
  itemId: string;
  titulo: string;
  /** Solo en editoriales: arma el enlace al perfil público (CU-08). */
  slug: string | null;
  createdAt: Date;
  /** A4: `false` si el destino está inactivo (o, en un juego, si su editorial lo está). */
  disponible: boolean;
  /** Juego: imagen. Editorial: logotipo. */
  imagenUrl: string | null;
  /** Juego: nombre de su editorial. */
  editorial: string | null;
  precio: number | null;
  stock: number | null;
  /** Editorial: distintivo de origen (producción propia) y cantidad de juegos activos. */
  propia: boolean | null;
  juegosActivos: number | null;
}

/** Un favorito de juego se puede sumar al carrito solo si está disponible y tiene stock (paso 8). */
export function puedeAgregarseAlCarrito(f: Pick<FavoritoResumen, 'tipo' | 'disponible' | 'stock'>): boolean {
  return f.tipo === 'product' && f.disponible && (f.stock ?? 0) > 0;
}
