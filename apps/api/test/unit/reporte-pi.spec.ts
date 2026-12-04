import { describe, expect, it } from 'vitest';
import { celdaSegura, nombreArchivoReporte, valorLegible } from '../../src/modules/institucional/domain/reporte-pi';

describe('CU-29 · RN-29.2 inyección de fórmulas', () => {
  it.each(['=HYPERLINK("http://x")', '+1', '-2+3', '@SUM(A1)', '\t=1', '\r=1'])('neutraliza %j', (v) => expect(celdaSegura(v)).toBe(`'${v}`));
  it.each(['4° A', 'Trabajo en equipo', '', 'a=b', 'Nota: -bien'])('deja igual %j', (v) => expect(celdaSegura(v)).toBe(v));
});

describe('CU-29 · nombre del archivo', () => {
  it('Acalud_Reporte_PI_[Institución]_[fecha].ext sin acentos ni símbolos', () => {
    expect(nombreArchivoReporte('Escuela N° 12 "Gral. San Martín"', '2026-12-04', 'pdf')).toBe('Acalud_Reporte_PI_Escuela_N_12_Gral_San_Martin_2026-12-04.pdf');
    expect(nombreArchivoReporte('***', '2026-12-04', 'xlsx')).toBe('Acalud_Reporte_PI_Institucion_2026-12-04.xlsx');
  });
});

describe('CU-29 · valores legibles para la hoja Sesiones_Detalle', () => {
  const base = { sesionId: 's', clave: 'k', numero: null, texto: null, booleano: null, lista: null };
  it('según el tipo', () => {
    expect(valorLegible({ ...base, tipo: 'scale_1_5', numero: 4 })).toBe(4);
    expect(valorLegible({ ...base, tipo: 'boolean', booleano: false })).toBe('No');
    expect(valorLegible({ ...base, tipo: 'multi_choice', lista: ['A', 'B'] })).toBe('A, B');
    expect(valorLegible({ ...base, tipo: 'single_choice', texto: 'X' })).toBe('X');
    expect(valorLegible({ ...base, tipo: 'short_text', texto: null })).toBe('');
  });
});
