import type { FiltroCatalogo, MotivoReporte, OrdenCatalogo } from '@/lib/api';

export const ORDENES: { valor: OrdenCatalogo; etiqueta: string }[] = [
  { valor: 'relevancia', etiqueta: 'Recomendados' },
  { valor: 'calificacion', etiqueta: 'Mejor calificados' },
  { valor: 'precio_asc', etiqueta: 'Menor precio' },
  { valor: 'precio_desc', etiqueta: 'Mayor precio' },
  { valor: 'recientes', etiqueta: 'Más recientes' },
];

export const MOTIVOS_REPORTE: { valor: MotivoReporte; etiqueta: string }[] = [
  { valor: 'spam', etiqueta: 'Spam o publicidad' },
  { valor: 'datos_menores', etiqueta: 'Datos personales de menores' },
  { valor: 'ofensivo', etiqueta: 'Lenguaje ofensivo' },
  { valor: 'otro', etiqueta: 'Otro' },
];

// Textos literales del CU-07.
export const SIN_RESULTADOS = 'No encontramos juegos que coincidan con esos criterios. Probá quitando algún filtro para ver más opciones.';
export const ERROR_CATALOGO = 'No pudimos cargar el catálogo en este momento';
export const NO_DISPONIBLE = 'Este juego ya no se encuentra disponible en el catálogo';
export const SIN_STOCK = 'Sin stock temporalmente';

/** "8 a 12 años", "Desde 6 años", "Hasta 4 jugadores"; `null` si no hay datos. */
export function rango(min: number | null, max: number | null, unidad: string): string | null {
  if (min !== null && max !== null) return min === max ? `${min} ${unidad}` : `${min} a ${max} ${unidad}`;
  if (min !== null) return `Desde ${min} ${unidad}`;
  if (max !== null) return `Hasta ${max} ${unidad}`;
  return null;
}

export function promedioTexto(promedio: number): string {
  return promedio.toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function resenasTexto(cantidad: number): string {
  return cantidad === 1 ? '1 reseña' : `${cantidad} reseñas`;
}

/** Lee los filtros de la URL (`?nivel=a&nivel=b&orden=…`) para conservarlos al volver atrás. */
export function filtroDesdeUrl(busqueda: string): FiltroCatalogo {
  const p = new URLSearchParams(busqueda);
  const num = (k: string) => {
    const v = p.get(k);
    return v === null || v === '' || Number.isNaN(Number(v)) ? undefined : Number(v);
  };
  const lista = (k: string) => (p.getAll(k).length > 0 ? p.getAll(k) : undefined);
  const orden = p.get('orden') as OrdenCatalogo | null;
  return {
    q: p.get('q') ?? undefined,
    nivel: lista('nivel'),
    materia: lista('materia'),
    habilidad: lista('habilidad'),
    editorial: lista('editorial'),
    edad: num('edad'),
    jugadores: num('jugadores'),
    duracion_max: num('duracion_max'),
    precio_min: num('precio_min'),
    precio_max: num('precio_max'),
    con_stock: p.get('con_stock') === 'true' || undefined,
    orden: orden !== null && ORDENES.some((o) => o.valor === orden) ? orden : undefined,
    pagina: num('pagina'),
  };
}

/** A6: valida antes de consultar. Devuelve errores por campo. */
export function erroresFiltro(f: FiltroCatalogo): Partial<Record<'precio_min' | 'edad' | 'jugadores' | 'duracion_max', string>> {
  const e: Partial<Record<'precio_min' | 'edad' | 'jugadores' | 'duracion_max', string>> = {};
  const negativo = (v: number | undefined) => v !== undefined && v < 0;
  if (negativo(f.precio_min) || negativo(f.precio_max)) e.precio_min = 'El precio no puede ser negativo.';
  else if (f.precio_min !== undefined && f.precio_max !== undefined && f.precio_min > f.precio_max) {
    e.precio_min = 'El precio mínimo no puede ser mayor que el precio máximo.';
  }
  if (negativo(f.edad)) e.edad = 'La edad no puede ser negativa.';
  if (f.jugadores !== undefined && f.jugadores < 1) e.jugadores = 'Ingresá al menos 1 jugador.';
  if (f.duracion_max !== undefined && f.duracion_max < 1) e.duracion_max = 'Ingresá una duración mayor a 0.';
  return e;
}
