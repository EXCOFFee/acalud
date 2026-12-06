import type { CarritoView, LineaCarritoView, LineaConJuego, TramoDescuento } from './carrito';

/** Redondeo a centavos (money). El cliente nunca manda precios: todo esto es server-side. */
export function redondear2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Descuento por volumen (RN-10.1): el mayor `descuento_pct` entre los tramos cuyo mínimo NO
 * supera la cantidad del mismo juego — `cantidad >= cantidad_minima` (**borde inclusivo**:
 * llevar JUSTO el umbral ya aplica el descuento). Sin tramo aplicable → 0 %.
 */
export function descuentoAplicable(cantidad: number, tramos: TramoDescuento[]): number {
  let pct = 0;
  for (const t of tramos) {
    if (cantidad >= t.cantidad_minima && t.descuento_pct > pct) pct = t.descuento_pct;
  }
  return pct;
}

/** "10" o "12,5": porcentaje en formato argentino, sin ceros sobrantes. */
export function formatearPct(pct: number): string {
  return String(redondear2(pct)).replace('.', ',');
}

/** Texto literal del paso 8 del CU-10. */
export function avisoVolumen(faltan: number, pct: number): string {
  return `Agregá ${faltan} ${faltan === 1 ? 'unidad' : 'unidades'} más de este juego para obtener ${formatearPct(pct)}% de descuento por volumen`;
}

function lineaView(l: LineaConJuego): LineaCarritoView {
  const descuento_pct = descuentoAplicable(l.cantidad, l.tramos);
  const precio_unitario = redondear2(l.precio_lista * (1 - descuento_pct / 100));
  const subtotal_bruto = redondear2(l.precio_lista * l.cantidad);
  const subtotal = redondear2(precio_unitario * l.cantidad);
  // El juego tiene un solo tramo (Δ2): es la regla que se muestra en el aviso.
  const regla = l.tramos.reduce<TramoDescuento | null>(
    (menor, t) => (menor === null || t.cantidad_minima < menor.cantidad_minima ? t : menor),
    null,
  );
  const faltan = regla !== null && descuento_pct === 0 ? regla.cantidad_minima - l.cantidad : null;
  return {
    juego_id: l.juego_id,
    nombre: l.nombre,
    imagen_url: l.imagen_url ?? null,
    editorial: l.editorial ?? null,
    cantidad: l.cantidad,
    precio_lista: l.precio_lista,
    descuento_pct,
    precio_unitario,
    subtotal_bruto,
    subtotal,
    ahorro: redondear2(subtotal_bruto - subtotal),
    stock_disponible: Math.max(l.stock_actual, 0),
    disponible: (l.activo ?? true) && l.stock_actual >= l.cantidad,
    umbral_volumen: regla?.cantidad_minima ?? null,
    descuento_volumen_pct: regla?.descuento_pct ?? null,
    unidades_para_descuento: faltan,
    aviso_volumen: faltan !== null && regla !== null ? avisoVolumen(faltan, regla.descuento_pct) : null,
  };
}

/** Arma la vista del carrito con precios, descuentos y totales calculados server-side (paso 8). */
export function calcularCarrito(lineas: LineaConJuego[], contexto: string | null): CarritoView {
  const vistas = lineas.map(lineaView);
  const subtotal = redondear2(vistas.reduce((s, v) => s + v.subtotal_bruto, 0));
  const total = redondear2(vistas.reduce((s, v) => s + v.subtotal, 0));
  const descuento_total = redondear2(subtotal - total);
  return {
    lineas: vistas,
    subtotal,
    descuento_total,
    total,
    ahorro_total: descuento_total,
    cantidad_items: vistas.reduce((s, v) => s + v.cantidad, 0),
    contexto,
  };
}
