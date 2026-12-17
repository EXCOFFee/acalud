import { describe, expect, it } from 'vitest';
import { esCuitValido, MENSAJES_CUIT, motivoCuitInvalido, normalizarCuit } from './cuit';

describe('CUIT (CU-16 A3: formato + dígito verificador módulo 11)', () => {
  it('acepta un CUIT válido con o sin guiones', () => {
    // 30-71234567-1: 3·5+0·4+7·3+1·2+2·7+3·6+4·5+5·4+6·3+7·2 = 142 → 11 - (142 % 11) = 1.
    expect(esCuitValido('30-71234567-1')).toBe(true);
    expect(esCuitValido('30712345671')).toBe(true);
  });

  it('rechaza el mismo CUIT con el verificador cambiado (error de tipeo)', () => {
    expect(esCuitValido('30-71234567-8')).toBe(false);
  });

  it('calcula bien otros verificadores, incluido el caso 11 → 0', () => {
    // 30-00000000: 3·5 = 15 → 15 % 11 = 4 → 11 - 4 = 7.
    expect(esCuitValido('30-00000000-7')).toBe(true);
    // 23-00000002: 2·5 + 3·4 + 2·2 = 26 → 26 % 11 = 4 → 7.
    expect(esCuitValido('23-00000002-7')).toBe(true);
    // 20-00000006: 2·5 + 6·2 = 22 → 22 % 11 = 0 → 11 - 0 = 11 → verificador 0.
    expect(esCuitValido('20-00000006-0')).toBe(true);
  });

  it('rechaza cuando 11 - resto da 10 (no existe verificador posible)', () => {
    // 20-00000001: 2·5 + 1·2 = 12 → 12 % 11 = 1 → 11 - 1 = 10 ⇒ ningún último dígito es válido.
    for (let d = 0; d <= 9; d++) expect(esCuitValido(`20-00000001-${d}`)).toBe(false);
  });

  it('rechaza longitudes o caracteres inválidos', () => {
    expect(esCuitValido('20-123-4')).toBe(false);
    expect(esCuitValido('30-7123456a-1')).toBe(false);
    expect(esCuitValido('')).toBe(false);
  });

  it('normaliza quitando guiones y espacios', () => {
    expect(normalizarCuit(' 30-71234567-1 ')).toBe('30712345671');
  });

  it('V148 · distingue formato de dígito verificador', () => {
    expect(motivoCuitInvalido('30-71234567-1')).toBeNull();
    expect(motivoCuitInvalido('3012345678912234')).toBe('formato');
    expect(motivoCuitInvalido('20-123-4')).toBe('formato');
    expect(motivoCuitInvalido('30-12345678-9')).toBe('verificador');
    expect(motivoCuitInvalido('30123456789')).toBe('verificador');
  });

  it('V148 · BUG-054: el ejemplo de cada mensaje es un CUIT válido', () => {
    for (const mensaje of Object.values(MENSAJES_CUIT)) {
      const ejemplo = /\d{2}-\d{8}-\d/.exec(mensaje)?.[0];
      if (ejemplo) expect(esCuitValido(ejemplo), `${ejemplo} en «${mensaje}»`).toBe(true);
    }
    expect(MENSAJES_CUIT.formato).toMatch(/\d{2}-\d{8}-\d/);
  });
});
