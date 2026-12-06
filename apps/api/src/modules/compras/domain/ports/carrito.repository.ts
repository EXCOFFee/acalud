import type { DatosJuego, LineaConJuego } from '../carrito';

/**
 * Puerto de persistencia del carrito B2C (CU-10). Un carrito por cuenta: el carrito
 * institucional (`contexto`) quedó oculto como Fase 2 (decisión V45) y se retira con `v1-final`.
 */
export interface CarritoRepository {
  /** Líneas del carrito de la cuenta con los datos de juego para el cálculo (no crea el carrito). */
  verLineas(cuentaId: string): Promise<LineaConJuego[]>;
  /** Datos vigentes de los juegos pedidos (paso 4); los inexistentes no vienen. */
  datosJuegos(ids: string[]): Promise<Map<string, DatosJuego>>;
  /**
   * Crea el carrito si no existía (poscondición 1) y actualiza `carts.updated_at`. Dentro de una
   * transacción, además bloquea la fila del carrito: dos pestañas no pierden unidades al sumar.
   */
  asegurarCarrito(cuentaId: string): Promise<string>;
  /** Cantidad actual del juego en el carrito (0 si no está). */
  cantidadEnCarrito(carritoId: string, juegoId: string): Promise<number>;
  /** Fija la cantidad de la línea (insert o update, UNIQUE (cart_id, product_id)). */
  fijarLinea(carritoId: string, juegoId: string, cantidad: number): Promise<void>;
  /** Quita la línea (idempotente). */
  quitarLinea(carritoId: string, juegoId: string): Promise<void>;
}

/** Unidad de trabajo del carrito: todo lo que hace `fn` entra en una sola transacción (RNF-03). */
export interface CarritoTransaccional {
  transaccion<T>(fn: (repo: CarritoRepository) => Promise<T>): Promise<T>;
}

export const CARRITO_REPOSITORY = Symbol('CarritoRepository');
export const CARRITO_TRANSACCIONAL = Symbol('CarritoTransaccional');
