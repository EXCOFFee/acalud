import { describe, expect, it } from 'vitest';
import { accionesPermitidas, cobrada, totalesLinea, validarMotivo, validarTracking } from '../../src/modules/compras/domain/orden-admin';

describe('CU-32 · acciones por estado (RN-32.1, RN-32.3, V26)', () => {
  it.each([
    ['pending', 'bank_transfer', ['confirmar_pago', 'cancelar']],
    ['pending', 'mercado_pago', ['cancelar']],
    ['under_review', 'mercado_pago', ['cancelar']],
    ['paid', 'mercado_pago', ['preparar', 'cancelar']],
    ['preparing', 'bank_transfer', ['despachar', 'cancelar']],
    ['shipped', 'mercado_pago', ['entregar', 'corregir_tracking']],
    ['delivered', 'mercado_pago', []],
    ['cancelled', 'bank_transfer', []],
  ] as const)('%s + %s → %j', (estado, medio, esperadas) => {
    expect(accionesPermitidas(estado, medio)).toEqual(esperadas);
  });
});

describe('CU-32 · tracking (paso 7 / RN-32.2)', () => {
  it('acepta alfanumérico de hasta 120', () => {
    expect(validarTracking('CP123456789AR')).toBeNull();
    expect(validarTracking('A'.repeat(120))).toBeNull();
  });
  it('rechaza vacío, símbolos y más de 120', () => {
    expect(validarTracking('  ')).toBe('Ingresá el código de seguimiento.');
    expect(validarTracking('CP 123')).toMatch(/letras y números/);
    expect(validarTracking('CP-123')).toMatch(/letras y números/);
    expect(validarTracking('A'.repeat(121))).toMatch(/120/);
  });
});

describe('CU-32 · motivo, reembolso y totales', () => {
  it('motivo obligatorio y acotado', () => {
    expect(validarMotivo('')).toBe('Indicá el motivo.');
    expect(validarMotivo('Solicitud del comprador')).toBeNull();
    expect(validarMotivo('x'.repeat(501))).toMatch(/500/);
  });
  it('reembolso solo si ya había cobrado', () => {
    expect([cobrada('pending'), cobrada('paid'), cobrada('preparing'), cobrada('under_review')]).toEqual([false, true, true, true]);
  });
  it('línea con descuento por volumen: unit_price ya viene descontado (lo cobrado)', () => {
    expect(totalesLinea(9000, 3, 10)).toEqual({ lista: 10000, bruto: 30000, descuento: 3000, neto: 27000 });
    expect(totalesLinea(999.99, 1, 0)).toEqual({ lista: 999.99, bruto: 999.99, descuento: 0, neto: 999.99 });
    expect(totalesLinea(0, 2, 100)).toEqual({ lista: 0, bruto: 0, descuento: 0, neto: 0 });
  });
});
