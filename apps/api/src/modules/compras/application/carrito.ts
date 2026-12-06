import type { CarritoView, OperacionCarrito } from '../domain/carrito';
import type { CarritoRepository, CarritoTransaccional } from '../domain/ports/carrito.repository';
import { calcularCarrito } from '../domain/precio';
import { agruparLineas, armarLineas, cantidadFinal, validarCantidadFinal } from '../domain/reglas-carrito';

/** Tope de líneas distintas que se aceptan de un carrito local (A1), para acotar la consulta. */
export const MAX_LINEAS_CARRITO = 100;

/** CU-10 paso 8–9 · Ver el carrito con precios, descuentos y totales calculados en el servidor. */
export class VerCarrito {
  constructor(private readonly repo: CarritoRepository) {}

  async ejecutar(cuentaId: string): Promise<CarritoView> {
    return calcularCarrito(await this.repo.verLineas(cuentaId), null);
  }
}

/**
 * CU-10 pasos 4–8 y A4 · Agregar (suma a lo que ya había) o fijar la cantidad (0 = quitar) de un
 * juego en el carrito de la cuenta. Todo en una transacción (RNF-03): si algo falla, el carrito
 * queda como estaba (escenario de fallo). No reserva stock (RN-10.3).
 */
export class OperarCarrito {
  constructor(private readonly uow: CarritoTransaccional) {}

  async ejecutar(cuentaId: string, op: OperacionCarrito): Promise<CarritoView> {
    return this.uow.transaccion(async (repo) => {
      const carritoId = await repo.asegurarCarrito(cuentaId);
      if (op.tipo === 'fijar' && op.cantidad === 0) {
        await repo.quitarLinea(carritoId, op.producto_id);
      } else {
        const juego = (await repo.datosJuegos([op.producto_id])).get(op.producto_id);
        const enCarrito = await repo.cantidadEnCarrito(carritoId, op.producto_id);
        const final = cantidadFinal(op, enCarrito);
        validarCantidadFinal(juego, final, enCarrito);
        await repo.fijarLinea(carritoId, op.producto_id, final);
      }
      return calcularCarrito(await repo.verLineas(cuentaId), null);
    });
  }
}

/** CU-10 A4 · Eliminar un juego del carrito (idempotente) y devolver el carrito recalculado. */
export class QuitarLinea {
  constructor(private readonly uow: CarritoTransaccional) {}

  async ejecutar(cuentaId: string, juegoId: string): Promise<CarritoView> {
    return this.uow.transaccion(async (repo) => {
      await repo.quitarLinea(await repo.asegurarCarrito(cuentaId), juegoId);
      return calcularCarrito(await repo.verLineas(cuentaId), null);
    });
  }
}

/**
 * CU-10 A1 · Carrito del visitante anónimo (decisión V44): vive en el navegador y el servidor
 * solo cotiza, sin guardar nada. Con `operacion`, valida esa operación igual que para una cuenta
 * (A2, A3); sin ella, cotiza lo que haya y marca como no disponible lo que ya no se puede comprar.
 */
export class CotizarCarrito {
  constructor(private readonly repo: CarritoRepository) {}

  async ejecutar(
    lineas: { producto_id: string; cantidad: number }[],
    operacion?: OperacionCarrito,
  ): Promise<CarritoView> {
    const cantidades = agruparLineas(lineas);
    const ids = [...new Set([...cantidades.keys(), ...(operacion ? [operacion.producto_id] : [])])];
    const juegos = await this.repo.datosJuegos(ids);
    if (operacion !== undefined) {
      const enCarrito = cantidades.get(operacion.producto_id) ?? 0;
      if (operacion.tipo === 'fijar' && operacion.cantidad === 0) {
        cantidades.delete(operacion.producto_id);
      } else {
        const final = cantidadFinal(operacion, enCarrito);
        validarCantidadFinal(juegos.get(operacion.producto_id), final, enCarrito);
        cantidades.set(operacion.producto_id, final);
      }
    }
    return calcularCarrito(armarLineas(cantidades, juegos), null);
  }
}

/**
 * CU-10 A1 (paso 4) · Al iniciar sesión o registrarse, el carrito del navegador se suma al de la
 * cuenta (decisión V44): si el juego ya estaba, se suman las cantidades con tope en el stock;
 * lo agotado, desactivado o inexistente se descarta. Una sola transacción.
 */
export class FusionarCarrito {
  constructor(private readonly uow: CarritoTransaccional) {}

  /**
   * CU-01 A4 · además del carrito, informa qué ítems se descartaron o recortaron (`ajustes`) para
   * que el cliente avise al usuario sin abortar el registro ni el ingreso.
   */
  async ejecutar(
    cuentaId: string,
    lineas: { producto_id: string; cantidad: number }[],
  ): Promise<CarritoView & { ajustes: AjusteFusion[] }> {
    const cantidades = agruparLineas(lineas);
    return this.uow.transaccion(async (repo) => {
      const carritoId = await repo.asegurarCarrito(cuentaId);
      const juegos = await repo.datosJuegos([...cantidades.keys()]);
      const ajustes: AjusteFusion[] = [];
      for (const [id, cantidad] of cantidades) {
        const j = juegos.get(id);
        if (j === undefined || j.activo === false || j.stock_actual <= 0) {
          ajustes.push({ producto_id: id, nombre: j?.nombre ?? null, solicitado: cantidad, aplicado: 0, motivo: 'no_disponible' });
          continue;
        }
        const previa = await repo.cantidadEnCarrito(carritoId, id);
        const final = Math.min(previa + cantidad, j.stock_actual);
        if (final < previa + cantidad) {
          ajustes.push({ producto_id: id, nombre: j.nombre, solicitado: cantidad, aplicado: Math.max(final - previa, 0), motivo: 'stock' });
        }
        await repo.fijarLinea(carritoId, id, final);
      }
      return { ...calcularCarrito(await repo.verLineas(cuentaId), null), ajustes };
    });
  }
}

/** Un ítem del carrito del navegador que no se pudo sumar tal cual (CU-01 A4). */
export interface AjusteFusion {
  producto_id: string;
  nombre: string | null;
  solicitado: number;
  aplicado: number;
  motivo: 'no_disponible' | 'stock';
}
