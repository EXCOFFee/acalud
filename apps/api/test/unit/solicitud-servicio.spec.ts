import { describe, expect, it } from 'vitest';
import { condicionTrasTicket, validarSolicitud } from '../../src/modules/institucional/domain/solicitud-servicio';

const HOY = '2026-12-05';
const base = { tipo: 'maintenance' as const, ejemplarId: 'e1', severidad: 'incomplete' as const, descripcion: 'Faltan tres cartas del mazo azul', fecha: null };

describe('CU-19 · validación (A6)', () => {
  it('acepta un mantenimiento completo', () => expect(validarSolicitud(base, HOY)).toEqual([]));
  it('marca ejemplar, severidad, descripción corta y fecha pasada', () => {
    const e = validarSolicitud({ ...base, ejemplarId: null, severidad: null, descripcion: 'roto', fecha: '2026-12-04' }, HOY);
    expect(e.map((x) => x.campo)).toEqual(['ejemplar', 'severidad', 'descripcion', 'fecha']);
  });
  it('reposición no pide severidad; la fecha de hoy vale', () => {
    expect(validarSolicitud({ ...base, tipo: 'replacement', severidad: null, fecha: HOY }, HOY)).toEqual([]);
  });
  it('jornada: sin ejemplar, con fecha obligatoria y futura', () => {
    const j = { tipo: 'special_workshop' as const, ejemplarId: null, severidad: null, descripcion: 'Jornada de juegos para 4 cursos de 2° ciclo', fecha: null };
    expect(validarSolicitud(j, HOY).map((x) => x.campo)).toEqual(['fecha']);
    expect(validarSolicitud({ ...j, fecha: HOY }, HOY)[0]!.mensaje).toBe('La fecha de la jornada tiene que ser futura.');
    expect(validarSolicitud({ ...j, fecha: '2026-12-20' }, HOY)).toEqual([]);
  });
});

describe('CU-19 · condición del ejemplar (paso 10)', () => {
  it.each([
    ['replacement', null, 'intact', 'damaged'],
    ['maintenance', 'incomplete', 'intact', 'incomplete'],
    ['maintenance', 'damaged', 'intact', 'damaged'],
    ['maintenance', 'incomplete', 'damaged', 'damaged'], // nunca mejora
    ['maintenance', 'damaged', 'incomplete', 'damaged'],
  ] as const)('%s con %s sobre %s → %s', (tipo, sev, actual, esperado) => expect(condicionTrasTicket(tipo, sev, actual)).toBe(esperado));
});
