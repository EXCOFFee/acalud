import { describe, expect, it } from 'vitest';
import type { DatosJuego } from '../../src/modules/compras/domain/carrito';
import { JuegoNoDisponible, ProductoSinStock, StockInsuficienteCarrito } from '../../src/modules/compras/domain/errores';
import { avisoVolumen, calcularCarrito, formatearPct } from '../../src/modules/compras/domain/precio';
import { agruparLineas, cantidadFinal, validarCantidadFinal } from '../../src/modules/compras/domain/reglas-carrito';

const juego = (over: Partial<DatosJuego> = {}): DatosJuego => ({
  juego_id: 'j1',
  nombre: 'Juego',
  precio_lista: 1000,
  stock_actual: 3,
  tramos: [],
  activo: true,
  ...over,
});

describe('CU-10 · validarCantidadFinal (pasos 4–6)', () => {
  it('acepta hasta el stock, inclusive', () => {
    expect(() => validarCantidadFinal(juego(), 3, 1)).not.toThrow();
  });

  it('A2: por encima del stock informa disponible y lo que ya había en el carrito', () => {
    try {
      validarCantidadFinal(juego(), 4, 2);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(StockInsuficienteCarrito);
      expect((e as StockInsuficienteCarrito).disponible).toBe(3);
      expect((e as StockInsuficienteCarrito).enCarrito).toBe(2);
    }
  });

  it('A3: inactivo o sin stock → ProductoSinStock; inexistente → JuegoNoDisponible', () => {
    expect(() => validarCantidadFinal(juego({ activo: false }), 1, 0)).toThrow(ProductoSinStock);
    expect(() => validarCantidadFinal(juego({ stock_actual: 0 }), 1, 0)).toThrow(ProductoSinStock);
    expect(() => validarCantidadFinal(undefined, 1, 0)).toThrow(JuegoNoDisponible);
  });

  it('agregar suma, fijar reemplaza', () => {
    expect(cantidadFinal({ tipo: 'agregar', producto_id: 'j1', cantidad: 2 }, 3)).toBe(5);
    expect(cantidadFinal({ tipo: 'fijar', producto_id: 'j1', cantidad: 2 }, 3)).toBe(2);
  });

  it('agruparLineas junta repetidos del mismo juego', () => {
    const m = agruparLineas([
      { producto_id: 'a', cantidad: 1 },
      { producto_id: 'b', cantidad: 2 },
      { producto_id: 'a', cantidad: 3 },
    ]);
    expect([...m]).toEqual([
      ['a', 4],
      ['b', 2],
    ]);
  });
});

describe('CU-10 · aviso y totales por volumen (paso 8, A5)', () => {
  it('el aviso usa el texto del CU, en singular con una unidad, y el % en formato argentino', () => {
    expect(avisoVolumen(3, 10)).toBe('Agregá 3 unidades más de este juego para obtener 10% de descuento por volumen');
    expect(avisoVolumen(1, 12.5)).toBe('Agregá 1 unidad más de este juego para obtener 12,5% de descuento por volumen');
    expect(formatearPct(7.25)).toBe('7,25');
  });

  it('sin regla de volumen no hay aviso; con la regla alcanzada tampoco', () => {
    const sinRegla = calcularCarrito([{ ...juego(), cantidad: 1 }], null).lineas[0];
    expect(sinRegla).toMatchObject({ umbral_volumen: null, unidades_para_descuento: null, aviso_volumen: null });
    const tramos = [{ cantidad_minima: 2, descuento_pct: 20 }];
    const alcanzada = calcularCarrito([{ ...juego({ tramos }), cantidad: 2 }], null);
    expect(alcanzada.lineas[0]).toMatchObject({ descuento_pct: 20, aviso_volumen: null, ahorro: 400 });
    expect(alcanzada).toMatchObject({ subtotal: 2000, descuento_total: 400, total: 1600, cantidad_items: 2 });
  });

  it('una línea de un juego inactivo queda no disponible aunque haya stock', () => {
    expect(calcularCarrito([{ ...juego({ activo: false }), cantidad: 1 }], null).lineas[0]?.disponible).toBe(false);
  });
});
