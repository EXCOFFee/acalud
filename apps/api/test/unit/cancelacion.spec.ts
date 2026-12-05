import { describe, expect, it } from 'vitest';
import { descripcionRetiro, validarCancelacion } from '../../src/modules/institucional/domain/cancelacion';

const HOY = '2026-12-05';
const base = { motivo: 'presupuesto', detalle: '', fecha: '2026-12-10', horario: 'Lunes a viernes de 9 a 12', contacto: 'Laura Gómez, secretaría', confirmacion: true };

describe('CU-20 · validación (paso 7 / A5)', () => {
  it('acepta un pedido completo; la fecha de hoy vale', () => {
    expect(validarCancelacion(base, HOY)).toEqual([]);
    expect(validarCancelacion({ ...base, fecha: HOY }, HOY)).toEqual([]);
  });
  it('marca motivo, fecha pasada, horario, contacto y casilla sin tildar', () => {
    const e = validarCancelacion({ motivo: 'x', detalle: '', fecha: '2026-12-04', horario: ' ', contacto: '', confirmacion: false }, HOY);
    expect(e.map((x) => x.campo)).toEqual(['motivo', 'fecha', 'horario', 'contacto', 'confirmacion']);
    expect(e[1]!.mensaje).toBe('La fecha sugerida para el retiro no puede ser anterior a hoy.');
  });
  it('"Otro" exige detalle de 10 caracteres; los demás motivos no', () => {
    expect(validarCancelacion({ ...base, motivo: 'otro', detalle: 'cierre' }, HOY).map((x) => x.campo)).toEqual(['detalle']);
    expect(validarCancelacion({ ...base, motivo: 'otro', detalle: 'La escuela se fusiona con otra' }, HOY)).toEqual([]);
  });
  it('fecha con formato inválido', () => {
    expect(validarCancelacion({ ...base, fecha: '10/12/2026' }, HOY).map((x) => x.campo)).toEqual(['fecha']);
  });
});

describe('CU-20 · descripción del ticket de retiro (paso 9)', () => {
  it('motivo, detalle, fecha en formato argentino, horario y contacto', () => {
    expect(descripcionRetiro({ ...base, detalle: 'recorte de la cooperadora' })).toBe(
      'Motivo: Restricción presupuestaria — recorte de la cooperadora.\nRetiro sugerido: 10/12/2026, Lunes a viernes de 9 a 12.\nContacto en la escuela: Laura Gómez, secretaría.',
    );
  });
  it('sin detalle no agrega el guion', () => {
    expect(descripcionRetiro(base).split('\n')[0]).toBe('Motivo: Restricción presupuestaria.');
  });
});
