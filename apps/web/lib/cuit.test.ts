import { describe, expect, it } from 'vitest';
import { EJEMPLO_CUIT, esCuitValido, MENSAJES_CUIT, motivoCuitInvalido } from './cuit';

describe('CUIT en la web (CU-16 A3, V148)', () => {
  it('acepta un CUIT válido con o sin guiones', () => {
    expect(esCuitValido('30-71234567-1')).toBe(true);
    expect(esCuitValido('30712345671')).toBe(true);
  });

  it('distingue formato de dígito verificador', () => {
    expect(motivoCuitInvalido('30-71234567-1')).toBeNull();
    expect(motivoCuitInvalido('3012345678912234')).toBe('formato');
    expect(motivoCuitInvalido('')).toBe('formato');
    // Los dos casos de la captura del equipo: 11 dígitos, verificador incorrecto.
    expect(motivoCuitInvalido('30-12345678-9')).toBe('verificador');
    expect(motivoCuitInvalido('30123456789')).toBe('verificador');
  });

  it('BUG-054: el ejemplo de los mensajes y del campo es un CUIT válido', () => {
    expect(esCuitValido(EJEMPLO_CUIT)).toBe(true);
    expect(MENSAJES_CUIT.formato).toContain(EJEMPLO_CUIT);
    for (const mensaje of Object.values(MENSAJES_CUIT)) {
      for (const ejemplo of mensaje.match(/\d{2}-\d{8}-\d/g) ?? []) expect(esCuitValido(ejemplo)).toBe(true);
    }
  });
});
