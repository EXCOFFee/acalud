import { describe, expect, it } from 'vitest';
import { accionesEjemplar } from '../../src/modules/institucional/application/ludoteca';

// CU-22 A7 (V97) · acciones que la APK ofrece tras escanear un ejemplar.
const libre = { ubicacion: 'assigned_to_school', condicion: 'intact', prestamo: null, ticketsAbiertos: [] };
const prestadoA = (docenteMiembroId: string) => ({
  ...libre,
  ubicacion: 'on_loan',
  prestamo: { id: 'p1', docenteMiembroId, docente: 'Ana', curso: '4.º B', desde: new Date() },
});

describe('CU-22 A7 · acciones por rol y estado', () => {
  it('encargado con un ejemplar libre en una ludoteca activa: prestar y reportar', () => {
    expect(accionesEjemplar('encargado', 'active', libre, 'yo')).toEqual(['ver_ficha', 'prestar', 'reportar']);
  });

  it('incompleto se presta (CU-23 A2 pide confirmar); dañado o retirado no', () => {
    expect(accionesEjemplar('encargado', 'active', { ...libre, condicion: 'incomplete' }, 'yo')).toContain('prestar');
    expect(accionesEjemplar('encargado', 'active', { ...libre, condicion: 'damaged' }, 'yo')).toEqual(['ver_ficha', 'reportar']);
    expect(accionesEjemplar('encargado', 'active', { ...libre, condicion: 'retired' }, 'yo')).not.toContain('prestar');
  });

  it('prestado: el encargado solo puede devolver; el ticket no se abre con el ejemplar fuera (CU-19 A3)', () => {
    expect(accionesEjemplar('encargado', 'active', prestadoA('otro'), 'yo')).toEqual(['ver_ficha', 'devolver']);
  });

  it('con un ticket abierto no se ofrece otro (CU-19 A4)', () => {
    expect(accionesEjemplar('encargado', 'active', { ...libre, ticketsAbiertos: [{ tipo: 'maintenance', estado: 'open' }] }, 'yo')).toEqual(['ver_ficha', 'prestar']);
  });

  it('en mora: solo consulta y devoluciones (A3)', () => {
    expect(accionesEjemplar('encargado', 'past_due', libre, 'yo')).toEqual(['ver_ficha']);
    expect(accionesEjemplar('encargado', 'past_due', prestadoA('otro'), 'yo')).toEqual(['ver_ficha', 'devolver']);
  });

  it('docente: ver la ficha y, si el préstamo es suyo, cargar la sesión (CU-26); nunca gestión física', () => {
    expect(accionesEjemplar('docente', 'active', libre, 'yo')).toEqual(['ver_ficha']);
    expect(accionesEjemplar('docente', 'active', prestadoA('yo'), 'yo')).toEqual(['ver_ficha', 'cargar_sesion']);
    expect(accionesEjemplar('docente', 'active', prestadoA('otro'), 'yo')).toEqual(['ver_ficha']);
  });
});
