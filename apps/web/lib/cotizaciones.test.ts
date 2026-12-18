import { afterEach, describe, expect, it, vi } from 'vitest';
import { fechaHora } from './cotizaciones';

const NBSP = ' ';

describe('fechaHora (V150/V154)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('la hora queda unida con espacios duros: solo se puede partir después de la coma', () => {
    const texto = fechaHora('2026-12-17T06:52:00Z'); // 3:52 a. m. en Buenos Aires
    const [fecha, hora] = texto.split(', ');
    expect(fecha).toBe('17/12/26');
    expect(hora).toBe(`3:52${NBSP}a.${NBSP}m.`);
    expect(hora).not.toMatch(/ /);
  });

  it('también cuando el motor separa «a.» y «m.» con un espacio común (Chromium)', () => {
    // `format` es un getter por instancia en V8: se reemplaza el constructor que usa fechaHora.
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(
      () => ({ format: () => '17/12/26, 3:52 a. m.' }) as unknown as Intl.DateTimeFormat,
    );
    expect(fechaHora('2026-12-17T06:52:00Z')).toBe(`17/12/26, 3:52${NBSP}a.${NBSP}m.`);
  });
});
