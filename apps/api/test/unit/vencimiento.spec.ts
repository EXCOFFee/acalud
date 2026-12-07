import { describe, expect, it } from 'vitest';
import { estaVencida, sumarHorasHabiles, venceEn } from '../../src/modules/compras/domain/vencimiento';

// V1 · Vencimiento de órdenes. Argentina = UTC-3 sin horario de verano. 2026-12-04 es viernes.
const ar = (iso: string): Date => new Date(`${iso}-03:00`);

describe('sumarHorasHabiles (solo lunes a viernes, hora argentina)', () => {
  it('entre semana corre como el reloj: lunes 10:00 + 48 h = miércoles 10:00', () => {
    expect(sumarHorasHabiles(ar('2026-11-30T10:00:00'), 48)).toEqual(ar('2026-12-02T10:00:00'));
  });

  it('el fin de semana no cuenta: viernes 18:00 + 48 h = martes 18:00', () => {
    expect(sumarHorasHabiles(ar('2026-12-04T18:00:00'), 48)).toEqual(ar('2026-12-08T18:00:00'));
  });

  it('jueves 18:00 + 48 h = lunes 18:00', () => {
    expect(sumarHorasHabiles(ar('2026-12-03T18:00:00'), 48)).toEqual(ar('2026-12-07T18:00:00'));
  });

  it('una orden hecha el sábado empieza a contar el lunes a las 00:00', () => {
    expect(sumarHorasHabiles(ar('2026-12-05T10:00:00'), 48)).toEqual(ar('2026-12-09T00:00:00'));
  });

  it('una orden hecha el domingo también empieza el lunes a las 00:00', () => {
    expect(sumarHorasHabiles(ar('2026-12-06T23:30:00'), 48)).toEqual(ar('2026-12-09T00:00:00'));
  });

  it('cerca de la medianoche argentina usa el día argentino, no el UTC', () => {
    // Viernes 22:00 AR = sábado 01:00 UTC: sigue siendo viernes en Argentina.
    expect(sumarHorasHabiles(new Date('2026-12-05T01:00:00Z'), 48)).toEqual(ar('2026-12-08T22:00:00'));
  });
});

describe('venceEn / estaVencida', () => {
  const creada = ar('2026-12-01T09:00:00'); // martes

  it('Mercado Pago vence a las 24 horas corridas', () => {
    const o = { medio: 'mercado_pago' as const, creada, tieneComprobante: false };
    expect(venceEn(o)).toEqual(ar('2026-12-02T09:00:00'));
    expect(estaVencida(o, ar('2026-12-02T08:59:00'))).toBe(false);
    expect(estaVencida(o, ar('2026-12-02T09:00:00'))).toBe(true);
  });

  it('la transferencia sin comprobante vence a las 48 horas hábiles', () => {
    const o = { medio: 'bank_transfer' as const, creada, tieneComprobante: false };
    expect(venceEn(o)).toEqual(ar('2026-12-03T09:00:00'));
    expect(estaVencida(o, ar('2026-12-03T08:00:00'))).toBe(false);
    expect(estaVencida(o, ar('2026-12-03T09:00:00'))).toBe(true);
  });

  it('la transferencia con comprobante no vence: la decide el Backoffice', () => {
    const o = { medio: 'bank_transfer' as const, creada, tieneComprobante: true };
    expect(venceEn(o)).toBeNull();
    expect(estaVencida(o, ar('2027-01-01T00:00:00'))).toBe(false);
  });
});
