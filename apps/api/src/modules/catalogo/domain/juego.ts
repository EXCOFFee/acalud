/**
 * CU-07 (v2) · Explorar y Filtrar Catálogo Curado. Read-model público del Módulo A (B2C).
 *
 * RN-07.1: solo se exponen el precio minorista (`products.price`) y el stock comercial
 * (`products.stock`); nunca la flota de comodato ni costos mayoristas. RN-07.3: sin demos ni
 * descargas. V7: una reseña reportada (`flagged`) sigue visible y cuenta para el promedio.
 */

export type OrdenCatalogo = 'relevancia' | 'calificacion' | 'precio_asc' | 'precio_desc' | 'recientes';

export const ORDENES_CATALOGO: readonly OrdenCatalogo[] = ['relevancia', 'calificacion', 'precio_asc', 'precio_desc', 'recientes'];

/** Estados de moderación que se muestran en la vidriera (RN-07.2 + V7). */
export const ESTADOS_RESENA_VISIBLES = ['published', 'flagged'] as const;

/** A4 / V39: cuántos títulos similares se sugieren. */
export const MAX_SIMILARES = 4;

export interface FiltroCatalogo {
  q: string | undefined;
  niveles: string[];
  materias: string[];
  habilidades: string[];
  editoriales: string[];
  edad: number | undefined;
  jugadores: number | undefined;
  duracionMax: number | undefined;
  precioMin: number | undefined;
  precioMax: number | undefined;
  soloConStock: boolean;
  orden: OrdenCatalogo;
  pagina: number;
  tamanio: number;
}

export interface Calificacion {
  /** Promedio con un decimal; `null` si el juego todavía no tiene reseñas visibles. */
  promedio: number | null;
  cantidad: number;
}

export interface DescuentoVolumen {
  cantidad_minima: number;
  descuento_pct: number;
}

export interface EditorialResumen {
  id: string;
  nombre: string;
  slug: string | null;
}

/** Tarjeta de la grilla (paso 3). */
export interface JuegoResumen {
  id: string;
  nombre: string;
  imagen_url: string | null;
  editorial: EditorialResumen | null;
  niveles: string[];
  /** V126: la tarjeta dibuja su tapa según la materia. */
  materias: string[];
  habilidades: string[];
  edad_min: number | null;
  edad_max: number | null;
  jugadores_min: number | null;
  jugadores_max: number | null;
  duracion_minutos: number | null;
  calificacion: Calificacion;
  precio: number;
  descuento_volumen: DescuentoVolumen | null;
  con_stock: boolean;
}

export interface Etiqueta {
  id: string;
  nombre: string;
}

/** Ficha Pedagógica y Técnica (paso 7). Las reseñas se paginan aparte. */
export interface JuegoDetalle {
  id: string;
  sku: string | null;
  nombre: string;
  descripcion: string;
  imagen_url: string | null;
  editorial: (EditorialResumen & { logo_url: string | null; propia: boolean }) | null;
  precio: number;
  descuento_volumen: DescuentoVolumen | null;
  /** RN-07.1: stock comercial B2C real; tope del selector de cantidad. */
  stock: number;
  resumen_pedagogico: string | null;
  plan_continuidad: string | null;
  tutorial_url: string | null;
  niveles: Etiqueta[];
  materias: Etiqueta[];
  habilidades: (Etiqueta & { descripcion: string | null })[];
  edad_min: number | null;
  edad_max: number | null;
  jugadores_min: number | null;
  jugadores_max: number | null;
  duracion_minutos: number | null;
  peso_gramos: number | null;
  dimensiones_cm: { largo: number; ancho: number; alto: number } | null;
  calificacion: Calificacion & { distribucion: { estrellas: number; cantidad: number }[] };
}

export interface PaginaJuegos {
  datos: JuegoResumen[];
  total: number;
}

/** Catálogos maestros de los filtros (paso 2) y, con sesión, el perfil docente (A2). */
export interface FiltrosDisponibles {
  niveles: Etiqueta[];
  materias: Etiqueta[];
  habilidades: (Etiqueta & { descripcion: string | null })[];
  editoriales: (EditorialResumen & { propia: boolean })[];
  perfil_docente: { niveles: string[]; materias: string[] } | null;
}

export interface ErrorDeCampo {
  campo: string;
  mensaje: string;
}

export const MENSAJE_RANGO_PRECIO = 'El precio mínimo no puede ser mayor que el precio máximo.';

/** A6: rangos coherentes. Los negativos los rechaza el esquema de entrada. */
export function validarFiltro(f: Pick<FiltroCatalogo, 'precioMin' | 'precioMax'>): ErrorDeCampo[] {
  if (f.precioMin !== undefined && f.precioMax !== undefined && f.precioMin > f.precioMax) {
    return [{ campo: 'precio_min', mensaje: MENSAJE_RANGO_PRECIO }];
  }
  return [];
}

/** RNF-02: el texto libre se busca literal; `%`, `_` y `\` no actúan como comodines de LIKE. */
export function patronBusqueda(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export function redondearPromedio(promedio: number | null): number | null {
  return promedio === null ? null : Math.round(promedio * 10) / 10;
}

/** Distribución de estrellas de 5 a 1, con ceros donde no hay reseñas. */
export function distribucionEstrellas(conteos: { estrellas: number; cantidad: number }[]): { estrellas: number; cantidad: number }[] {
  return [5, 4, 3, 2, 1].map((e) => ({ estrellas: e, cantidad: conteos.find((c) => c.estrellas === e)?.cantidad ?? 0 }));
}

/** Un único tramo por producto (columnas `wholesale_*`); incompleto → sin descuento. */
export function descuentoVolumen(umbral: number | null, pct: number | null): DescuentoVolumen | null {
  return umbral !== null && pct !== null && pct > 0 ? { cantidad_minima: umbral, descuento_pct: pct } : null;
}
