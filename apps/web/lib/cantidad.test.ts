import { describe, expect, it } from 'vitest';
import { normalizarCantidad } from './cantidad';

describe('normalizarCantidad (V143)', () => {
  it('respeta un número válido dentro del stock', () => {
    expect(normalizarCantidad('3', 1000)).toEqual({ valor: 3, ajustada: false });
    expect(normalizarCantidad(' 122 ', 1000)).toEqual({ valor: 122, ajustada: false });
  });

  it('un campo vacío o en cero vuelve a 1 sin marcarlo como ajuste', () => {
    expect(normalizarCantidad('', 1000)).toEqual({ valor: 1, ajustada: false });
    expect(normalizarCantidad('0', 1000)).toEqual({ valor: 1, ajustada: false });
  });

  it('decimales, negativos y texto no son una cantidad', () => {
    for (const t of ['2.5', '-4', 'abc', '1e3']) expect(normalizarCantidad(t, 1000)).toEqual({ valor: 1, ajustada: false });
  });

  it('lo que pasa el stock baja al máximo disponible y avisa', () => {
    expect(normalizarCantidad('5000', 1000)).toEqual({ valor: 1000, ajustada: true });
    expect(normalizarCantidad('99999999999999999999', 7)).toEqual({ valor: 7, ajustada: true });
  });

  it('sin stock el máximo es 1', () => {
    expect(normalizarCantidad('4', 0)).toEqual({ valor: 1, ajustada: true });
  });
});
