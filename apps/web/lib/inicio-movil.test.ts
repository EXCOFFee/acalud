import { describe, expect, it } from 'vitest';
import { conEscuela, elegirEscuela } from './escuela-activa';
import { contarEjemplares, diasDesde, prestamosMasAntiguos, solicitudesAbiertas, textoAntiguedad } from './resumen-ludoteca';

describe('RFM-01 · escuela activa', () => {
  const propias = ['a', 'b', 'c'];

  it('prefiere la pedida en la URL, después la recordada y si no la primera', () => {
    expect(elegirEscuela(propias, 'b', 'c')).toBe('b');
    expect(elegirEscuela(propias, null, 'c')).toBe('c');
    expect(elegirEscuela(propias, null, null)).toBe('a');
  });

  it('ignora ids que no son de la persona (otra cuenta en el mismo teléfono)', () => {
    expect(elegirEscuela(propias, 'ajena', 'otra-ajena')).toBe('a');
  });

  it('sin escuelas no elige ninguna', () => {
    expect(elegirEscuela([], 'a', 'a')).toBeNull();
  });

  it('arma la ruta con la escuela codificada', () => {
    expect(conEscuela('/mis-sesiones', 'x y')).toBe('/mis-sesiones?institucion=x%20y');
    expect(conEscuela('/mis-sesiones', null)).toBe('/mis-sesiones');
  });
});

describe('RFM-10 · resumen operativo del Encargado', () => {
  it('suma los ejemplares de todos los juegos', () => {
    expect(
      contarEjemplares([
        { disponibles: 2, prestados: 1, no_disponibles: 0 },
        { disponibles: 0, prestados: 3, no_disponibles: 1 },
      ]),
    ).toEqual({ disponibles: 2, prestados: 4, fuera_de_servicio: 1 });
    expect(contarEjemplares([])).toEqual({ disponibles: 0, prestados: 0, fuera_de_servicio: 0 });
  });

  it('ordena los préstamos del más viejo al más nuevo y corta', () => {
    const p = [{ desde: '2026-12-05T10:00:00Z' }, { desde: '2026-11-20T10:00:00Z' }, { desde: '2026-12-01T10:00:00Z' }];
    expect(prestamosMasAntiguos(p, 2).map((x) => x.desde)).toEqual(['2026-11-20T10:00:00Z', '2026-12-01T10:00:00Z']);
    expect(p[0]!.desde).toBe('2026-12-05T10:00:00Z'); // no modifica la lista original
  });

  it('cuenta como abiertas las pendientes, agendadas y en curso', () => {
    const estados = ['open', 'scheduled', 'in_progress', 'resolved', 'closed'] as const;
    expect(solicitudesAbiertas(estados.map((estado) => ({ estado })))).toBe(3);
  });

  it('calcula la antigüedad en días y nunca da negativo', () => {
    const ahora = Date.parse('2026-12-09T12:00:00Z');
    expect(diasDesde('2026-12-02T12:00:00Z', ahora)).toBe(7);
    expect(diasDesde('2026-12-10T12:00:00Z', ahora)).toBe(0);
    expect([0, 1, 5].map(textoAntiguedad)).toEqual(['hoy', 'hace 1 día', 'hace 5 días']);
  });
});
