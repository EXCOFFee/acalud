/**
 * V143 · Cantidad que se escribe a mano en la ficha de un juego.
 *
 * El campo deja escribir libre (se puede borrar el 1) y recién al salir del campo, con Enter o al
 * agregar al carrito se pasa por acá: así nunca viaja un 0 o un vacío y no se pide más que el stock.
 */
export interface CantidadNormalizada {
  /** Unidades a pedir: entero entre 1 y el stock (o 1 si no hay stock). */
  valor: number;
  /** true cuando lo escrito superaba el stock y se bajó al máximo disponible. */
  ajustada: boolean;
}

export function normalizarCantidad(texto: string, stock: number): CantidadNormalizada {
  const maximo = Math.max(1, Math.floor(stock));
  const limpio = texto.trim();
  if (!/^\d+$/.test(limpio)) return { valor: 1, ajustada: false };
  const n = Number(limpio); // con muchos dígitos puede dar un número enorme o Infinity: igual supera el stock
  if (n < 1) return { valor: 1, ajustada: false };
  if (n > maximo) return { valor: maximo, ajustada: true };
  return { valor: n, ajustada: false };
}
