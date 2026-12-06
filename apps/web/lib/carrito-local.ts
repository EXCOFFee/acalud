// CU-10 A1 (decisión V44) · Carrito del visitante sin sesión: vive en el navegador. Acá solo se
// guardan juego y cantidad; precios, descuentos y stock los cotiza siempre el servidor (RN-10.5).
// Al iniciar sesión o registrarse se suma al carrito de la cuenta; al cerrar sesión se borra (RNF-02).

export interface LineaLocal {
  producto_id: string;
  cantidad: number;
}

const CLAVE = 'acalud_carrito_local';
/** Aviso a la barra de navegación para que actualice el contador del ícono del carrito. */
export const EVENTO_CARRITO = 'acalud:carrito';

function esLinea(x: unknown): x is LineaLocal {
  if (typeof x !== 'object' || x === null) return false;
  const l = x as Record<string, unknown>;
  return typeof l['producto_id'] === 'string' && typeof l['cantidad'] === 'number' && l['cantidad'] >= 1;
}

export function leerCarritoLocal(): LineaLocal[] {
  try {
    const crudo = localStorage.getItem(CLAVE);
    if (crudo === null) return [];
    const datos: unknown = JSON.parse(crudo);
    return Array.isArray(datos) ? datos.filter(esLinea) : [];
  } catch {
    return []; // sin localStorage (SSR/export) o contenido dañado
  }
}

export function guardarCarritoLocal(lineas: LineaLocal[]): void {
  try {
    if (lineas.length === 0) localStorage.removeItem(CLAVE);
    else localStorage.setItem(CLAVE, JSON.stringify(lineas));
  } catch {
    /* sin localStorage: el carrito anónimo no se puede guardar */
  }
}

export function vaciarCarritoLocal(): void {
  guardarCarritoLocal([]);
}

export function cantidadLocal(): number {
  return leerCarritoLocal().reduce((s, l) => s + l.cantidad, 0);
}

/** Avisa que cambió la cantidad de unidades del carrito (el ícono de la cabecera se actualiza). */
export function avisarCambioCarrito(cantidadItems: number): void {
  try {
    window.dispatchEvent(new CustomEvent<number>(EVENTO_CARRITO, { detail: cantidadItems }));
  } catch {
    /* sin window (SSR/export) */
  }
}
