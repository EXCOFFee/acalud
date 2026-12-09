// CU-10 · Operaciones del carrito para la pantalla. Con sesión van a la cuenta; sin sesión (401) caen
// al carrito del navegador, que el servidor solo cotiza (A1, V44). Así las pantallas no repiten la
// lógica de los dos modos. Toda operación avisa a la cabecera para actualizar el contador.
import {
  api,
  ApiError,
  PROBLEMA_SIN_STOCK,
  PROBLEMA_STOCK_INSUFICIENTE,
  type CarritoView,
  type OperacionCarrito,
} from '@/lib/api';
import { avisarCambioCarrito, cantidadLocal, guardarCarritoLocal, leerCarritoLocal } from '@/lib/carrito-local';
import { haySesionProbable } from '@/lib/token-sesion';

export interface ResultadoCarrito {
  carrito: CarritoView;
  /** true = carrito del navegador (sin sesión). */
  anonimo: boolean;
}

/** Texto de A7 para cualquier falla técnica. */
export const MENSAJE_CARRITO_ERROR = 'No pudimos actualizar tu carrito en este momento. Intentá nuevamente.';

/** Texto de A6 para una cantidad cero, negativa o no numérica. */
export const MENSAJE_CANTIDAD_INVALIDA = 'Ingresá una cantidad válida mayor o igual a 1.';

const sinSesion = (err: unknown): boolean => err instanceof ApiError && err.status === 401;

// V109: sin pista de sesión ni se le pregunta a la API: se va directo al carrito del navegador, sin el 401.

function terminar(carrito: CarritoView, anonimo: boolean): ResultadoCarrito {
  if (anonimo) guardarCarritoLocal(carrito.lineas.map((l) => ({ producto_id: l.juego_id, cantidad: l.cantidad })));
  avisarCambioCarrito(carrito.cantidad_items);
  return { carrito, anonimo };
}

async function cotizarLocal(operacion?: OperacionCarrito): Promise<ResultadoCarrito> {
  return terminar(await api.cotizarCarrito(leerCarritoLocal(), operacion), true);
}

export async function verCarrito(): Promise<ResultadoCarrito> {
  if (!haySesionProbable()) return cotizarLocal();
  try {
    return terminar(await api.verCarrito(), false);
  } catch (err) {
    if (sinSesion(err)) return cotizarLocal();
    throw err;
  }
}

/** Pasos 1–8: suma `cantidad` a lo que ya había del juego. */
export async function agregarAlCarrito(productoId: string, cantidad: number): Promise<ResultadoCarrito> {
  if (!haySesionProbable()) return cotizarLocal({ tipo: 'agregar', producto_id: productoId, cantidad });
  try {
    return terminar(await api.agregarAlCarrito(productoId, cantidad), false);
  } catch (err) {
    if (sinSesion(err)) return cotizarLocal({ tipo: 'agregar', producto_id: productoId, cantidad });
    throw err;
  }
}

/** A4: fija la cantidad de la línea (0 la quita). */
export async function fijarCantidad(productoId: string, cantidad: number): Promise<ResultadoCarrito> {
  if (!haySesionProbable()) return cotizarLocal({ tipo: 'fijar', producto_id: productoId, cantidad });
  try {
    return terminar(await api.ponerLinea(productoId, cantidad), false);
  } catch (err) {
    if (sinSesion(err)) return cotizarLocal({ tipo: 'fijar', producto_id: productoId, cantidad });
    throw err;
  }
}

export const quitarDelCarrito = (productoId: string): Promise<ResultadoCarrito> => fijarCantidad(productoId, 0);

/** Cantidad de unidades para el ícono de la cabecera: la de la cuenta o la del navegador (sin pedir cotización). */
export async function cantidadEnCarrito(): Promise<number> {
  if (!haySesionProbable()) return cantidadLocal();
  try {
    return (await api.verCarrito()).cantidad_items;
  } catch (err) {
    return sinSesion(err) ? cantidadLocal() : 0;
  }
}

/** Qué le pasó a la operación, para que la pantalla muestre el mensaje y las opciones del CU. */
export type FalloCarrito =
  | { tipo: 'stock-insuficiente'; mensaje: string; disponible: number; enCarrito: number } // A2
  | { tipo: 'sin-stock'; mensaje: string } // A3
  | { tipo: 'no-disponible'; mensaje: string } // 404: el juego ya no existe
  | { tipo: 'invalido'; mensaje: string } // A6 (422)
  | { tipo: 'error'; mensaje: string }; // A7

export function interpretarFallo(err: unknown): FalloCarrito {
  if (err instanceof ApiError) {
    const p = err.problema;
    if (err.status === 409 && p.type === PROBLEMA_STOCK_INSUFICIENTE && p.stock) {
      return { tipo: 'stock-insuficiente', mensaje: err.message, disponible: p.stock.disponible, enCarrito: p.stock.en_carrito };
    }
    if (err.status === 409 && p.type === PROBLEMA_SIN_STOCK) return { tipo: 'sin-stock', mensaje: err.message };
    if (err.status === 404) return { tipo: 'no-disponible', mensaje: err.message };
    if (err.status === 422) return { tipo: 'invalido', mensaje: MENSAJE_CANTIDAD_INVALIDA };
  }
  return { tipo: 'error', mensaje: MENSAJE_CARRITO_ERROR };
}
