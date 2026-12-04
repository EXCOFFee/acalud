import { describe, expect, it } from 'vitest';
import { consolidarIndicadores, MAX_TEXTOS } from '../../src/modules/institucional/domain/indicadores-pi';
import type { CampoDeVersion, RespuestaDeSesion } from '../../src/modules/institucional/domain/ports/dashboard-pi.repository';
import { cicloLectivo, cuatrimestre } from '../../src/modules/institucional/domain/periodo-escolar';

describe('CU-28 · períodos escolares (decisión 2026-12-04)', () => {
  it.each([
    ['2026-12-04', { desde: '2026-03-01', hasta: '2026-12-04' }],
    ['2026-03-01', { desde: '2026-03-01', hasta: '2026-03-01' }],
    ['2027-02-10', { desde: '2026-03-01', hasta: '2026-12-31' }],
  ])('ciclo lectivo en curso el %s', (hoy, rango) => expect(cicloLectivo(hoy)).toEqual(rango));
  it.each([
    ['2026-05-20', { desde: '2026-03-01', hasta: '2026-05-20' }],
    ['2026-07-31', { desde: '2026-03-01', hasta: '2026-07-31' }],
    ['2026-08-01', { desde: '2026-08-01', hasta: '2026-08-01' }],
    ['2027-01-15', { desde: '2026-08-01', hasta: '2026-12-31' }],
  ])('cuatrimestre escolar en curso el %s', (hoy, rango) => expect(cuatrimestre(hoy)).toEqual(rango));
});

const C = (id: string, clave: string, tipo: CampoDeVersion['tipo'], version: number, extra: Partial<CampoDeVersion> = {}): CampoDeVersion => ({
  id,
  clave,
  etiqueta: `${clave} v${version}`,
  tipo,
  opciones: null,
  version,
  orden: 1,
  ...extra,
});
const R = (campoId: string, extra: Partial<RespuestaDeSesion> = {}): RespuestaDeSesion => ({ campoId, fecha: '2026-10-01', numero: null, texto: null, booleano: null, lista: null, ...extra });

describe('CU-28 · consolidación de indicadores (A4, RN-25.2)', () => {
  const campos = [
    C('e1', 'equipo', 'scale_1_5', 1),
    C('e2', 'equipo', 'scale_1_5', 2, { orden: 2 }),
    // Cambió de tipo en la v2: no se mezcla.
    C('c1', 'clima', 'boolean', 1),
    C('c2', 'clima', 'single_choice', 2, { opciones: ['Tranquilo', 'Disperso'], orden: 1 }),
  ];
  const respuestas = [R('e1', { numero: 5 }), R('e2', { numero: 3 }), R('e2', { numero: 4 }), R('c1', { booleano: true }), R('c2', { texto: 'Disperso' })];

  it('junta misma clave y tipo entre versiones, con n y versiones; separa si cambió el tipo', () => {
    const ind = consolidarIndicadores(campos, respuestas, false);
    expect(ind.map((i) => [i.clave, i.tipo, i.versiones, i.n])).toEqual([
      ['clima', 'single_choice', [2], 1],
      ['equipo', 'scale_1_5', [1, 2], 3],
      ['clima', 'boolean', [1], 1],
    ]);
    const equipo = ind.find((i) => i.clave === 'equipo')!;
    expect(equipo.etiqueta).toBe('equipo v2'); // la etiqueta de la versión más reciente
    expect(equipo.promedio).toBe(4);
    expect(equipo.distribucion).toEqual([
      { valor: '1', cantidad: 0 },
      { valor: '2', cantidad: 0 },
      { valor: '3', cantidad: 1 },
      { valor: '4', cantidad: 1 },
      { valor: '5', cantidad: 1 },
    ]);
    expect(ind.find((i) => i.tipo === 'single_choice')!.distribucion).toEqual([
      { valor: 'Tranquilo', cantidad: 0 },
      { valor: 'Disperso', cantidad: 1 },
    ]);
  });

  it('con una versión elegida, cada campo va por separado', () => {
    expect(consolidarIndicadores(campos.slice(0, 2), respuestas, true).map((i) => i.n)).toEqual([2, 1]);
  });

  it('multi_choice cuenta cada opción; boolean Sí/No; short_text los más recientes', () => {
    const ind = consolidarIndicadores(
      [C('m', 'hab', 'multi_choice', 1, { opciones: ['A', 'B'] }), C('b', 'cur', 'boolean', 1, { orden: 2 }), C('t', 'nota', 'short_text', 1, { orden: 3 })],
      [
        R('m', { lista: ['A', 'B'] }),
        R('m', { lista: ['A'] }),
        R('b', { booleano: false }),
        ...Array.from({ length: MAX_TEXTOS + 5 }, (_, i) => R('t', { texto: `obs ${i}`, fecha: `2026-10-${String(i + 1).padStart(2, '0')}` })),
      ],
      false,
    );
    expect(ind[0]!.distribucion).toEqual([
      { valor: 'A', cantidad: 2 },
      { valor: 'B', cantidad: 1 },
    ]);
    expect(ind[1]!.distribucion).toEqual([
      { valor: 'Sí', cantidad: 0 },
      { valor: 'No', cantidad: 1 },
    ]);
    expect(ind[2]!.textos).toHaveLength(MAX_TEXTOS);
    expect(ind[2]!.textos[0]!.texto).toBe(`obs ${MAX_TEXTOS + 4}`);
    expect(ind[2]!.n).toBe(MAX_TEXTOS + 5);
  });
});
