/**
 * CU-08 (v2) · Editoriales aliadas. Solo lo que es público: `contact_email` y
 * `wholesale_margin_pct` no existen en estos tipos a propósito (RN-08.2), así no hay forma de
 * mandarlos por error a la interfaz B2C.
 */
export interface EditorialResumen {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  description: string | null;
  /** RN-08.1: la marca propia de Acalud vive en la misma tabla y se distingue con un sello. */
  isOwnBrand: boolean;
  /** Juegos con `products.is_active` (paso 2). */
  activeGames: number;
}

/** Perfil (paso 6): lo mismo que la tarjeta, con la descripción completa. */
export type EditorialDetalle = EditorialResumen;

export interface FiltroEditoriales {
  /** Texto del buscador (paso 3). */
  q?: string | undefined;
  /** Niveles educativos en los que la editorial ofrece juegos (O entre ellos). */
  niveles: string[];
}
