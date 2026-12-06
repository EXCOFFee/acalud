import type { DatosJuego, LineaConJuego, OperacionCarrito } from './carrito';
import { JuegoNoDisponible, ProductoSinStock, StockInsuficienteCarrito } from './errores';

/**
 * CU-10 pasos 4–6 (A2, A3): valida que la cantidad final de un juego en el carrito se pueda
 * tener. Lanza el error del CU o no hace nada. `enCarrito` es lo que ya había antes de operar.
 */
export function validarCantidadFinal(
  juego: DatosJuego | undefined,
  cantidadFinal: number,
  enCarrito: number,
): void {
  if (juego === undefined) throw new JuegoNoDisponible();
  if (juego.activo === false || juego.stock_actual <= 0) throw new ProductoSinStock(juego.nombre);
  if (cantidadFinal > juego.stock_actual) {
    throw new StockInsuficienteCarrito(juego.nombre, juego.stock_actual, enCarrito);
  }
}

/** Cantidad final de una operación: agregar suma (paso 5), fijar reemplaza (A4). */
export function cantidadFinal(op: OperacionCarrito, enCarrito: number): number {
  return op.tipo === 'agregar' ? enCarrito + op.cantidad : op.cantidad;
}

/** Junta líneas repetidas del mismo juego sumando cantidades (un carrito local mal formado). */
export function agruparLineas(lineas: { producto_id: string; cantidad: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lineas) m.set(l.producto_id, (m.get(l.producto_id) ?? 0) + l.cantidad);
  return m;
}

/** Une cantidades con los datos del juego, en el orden dado; los juegos inexistentes se omiten. */
export function armarLineas(
  cantidades: Map<string, number>,
  juegos: Map<string, DatosJuego>,
): LineaConJuego[] {
  const lineas: LineaConJuego[] = [];
  for (const [id, cantidad] of cantidades) {
    const j = juegos.get(id);
    if (j !== undefined && cantidad > 0) lineas.push({ ...j, cantidad });
  }
  return lineas;
}
