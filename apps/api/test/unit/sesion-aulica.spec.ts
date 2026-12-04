import { describe, expect, it } from 'vitest';
import { type CampoSesion, validarSesion } from '../../src/modules/institucional/domain/sesion-aulica';

const NUCLEO = { fecha: '2026-12-03', curso: '4° A', alumnos: 25, duracion: 40, satisfaccion: 4 };
const HOY = '2026-12-04';
const RETIRO = '2026-12-01';
const C = (id: string, tipo: CampoSesion['tipo'], extra: Partial<CampoSesion> = {}): CampoSesion => ({ id, etiqueta: `Pregunta ${id}`, tipo, opciones: null, obligatorio: false, ...extra });

describe('CU-26 · núcleo fijo (A3)', () => {
  it('acepta un núcleo válido', () => expect(validarSesion(NUCLEO, [], [], HOY, RETIRO).errores).toEqual([]));
  it.each([
    [{ fecha: '2026-12-05' }, 'fecha', 'futura'],
    [{ fecha: '2026-11-30' }, 'fecha', '01/12/2026'],
    [{ curso: '  ' }, 'curso', 'curso'],
    [{ alumnos: 0 }, 'alumnos', '1 y 200'],
    [{ alumnos: 201 }, 'alumnos', '1 y 200'],
    [{ alumnos: 2.5 }, 'alumnos', 'entero'],
    [{ duracion: 481 }, 'duracion', '1 y 480'],
    [{ satisfaccion: 6 }, 'satisfaccion', '1 a 5'],
  ])('rechaza %o', (cambio, campo, texto) => {
    const e = validarSesion({ ...NUCLEO, ...cambio }, [], [], HOY, RETIRO).errores;
    expect(e).toHaveLength(1);
    expect(e[0]!.campo).toBe(campo);
    expect(e[0]!.mensaje).toContain(texto);
  });
  it('la fecha de hoy y la del retiro son válidas', () => {
    expect(validarSesion({ ...NUCLEO, fecha: HOY }, [], [], HOY, RETIRO).errores).toEqual([]);
    expect(validarSesion({ ...NUCLEO, fecha: RETIRO }, [], [], HOY, RETIRO).errores).toEqual([]);
  });
});

describe('CU-26 · campos del PI (RN-09, RN-25.1)', () => {
  const campos = [
    C('a', 'scale_1_5', { obligatorio: true }),
    C('b', 'single_choice', { opciones: ['X', 'Y'] }),
    C('c', 'multi_choice', { opciones: ['X', 'Y', 'Z'] }),
    C('d', 'boolean'),
    C('e', 'short_text'),
  ];
  it('tipa cada respuesta en su columna y omite los opcionales vacíos', () => {
    const r = validarSesion(NUCLEO, campos, [
      { campoId: 'a', valor: 3 },
      { campoId: 'b', valor: 'Y' },
      { campoId: 'c', valor: ['X', 'Z', 'X'] },
      { campoId: 'd', valor: false },
      { campoId: 'e', valor: '   ' },
    ], HOY, RETIRO);
    expect(r.errores).toEqual([]);
    expect(r.respuestas).toEqual([
      { campoId: 'a', valorNumero: 3, valorTexto: null, valorBooleano: null, valorJson: null },
      { campoId: 'b', valorNumero: null, valorTexto: 'Y', valorBooleano: null, valorJson: null },
      { campoId: 'c', valorNumero: null, valorTexto: null, valorBooleano: null, valorJson: ['X', 'Z'] },
      { campoId: 'd', valorNumero: null, valorTexto: null, valorBooleano: false, valorJson: null },
    ]);
  });
  it('marca obligatorios vacíos, valores fuera de tipo/opciones y respuestas de otro cuestionario', () => {
    const r = validarSesion(NUCLEO, campos, [
      { campoId: 'b', valor: 'W' },
      { campoId: 'c', valor: 'X' },
      { campoId: 'd', valor: 'sí' },
      { campoId: 'zzz', valor: 1 },
    ], HOY, RETIRO);
    expect(r.errores.map((e) => e.campo)).toEqual([null, 'a', 'b', 'c', 'd']);
    expect(r.errores[1]!.mensaje).toBe('Respondé «Pregunta a»: es obligatoria para el Proyecto Institucional.');
  });
  it('la escala solo admite enteros 1..5', () => {
    expect(validarSesion(NUCLEO, campos, [{ campoId: 'a', valor: 6 }], HOY, RETIRO).errores[0]!.campo).toBe('a');
    expect(validarSesion(NUCLEO, campos, [{ campoId: 'a', valor: 2.5 }], HOY, RETIRO).errores[0]!.campo).toBe('a');
  });
});
