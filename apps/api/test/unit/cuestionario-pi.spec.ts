import { describe, expect, it } from 'vitest';
import {
  claveDesdeEtiqueta,
  etiquetaProhibida,
  PLANTILLAS_PI_SUGERIDAS,
  resumenCambiosPi,
  validarPlantillaPi,
} from '../../src/modules/institucional/domain/cuestionario-pi';

const campo = (extra: Record<string, unknown> = {}) => ({ clave: 'trabajo_equipo', etiqueta: '¿Cómo trabajó el grupo?', tipo: 'scale_1_5' as const, obligatorio: true, ...extra });

describe('CU-25 · RN-02 términos prohibidos', () => {
  it.each(['Nombre del alumno', 'DNI', '¿Algún diagnóstico TEA/TDAH?', 'Certificado médico', 'Apellidos', 'Nombre de la niña', 'Teléfono de contacto', 'Documento'])(
    'rechaza «%s»',
    (t) => expect(etiquetaProhibida(t)).toBe(true),
  );
  it.each(['Nombre del juego', '¿Cómo fue el teatro?', 'Clima del aula', '¿Hubo trabajo en equipo?', 'Observación breve sobre el grupo'])('admite «%s»', (t) =>
    expect(etiquetaProhibida(t)).toBe(false),
  );
  it('ninguna plantilla sugerida dispara la regla y todas validan', () => {
    for (const s of PLANTILLAS_PI_SUGERIDAS) {
      expect(s.campos.some((c) => etiquetaProhibida(c.etiqueta))).toBe(false);
      expect(validarPlantillaPi({ titulo: s.titulo, campos: s.campos, declaracionPrivacidad: true, soloNucleo: false }).errores).toEqual([]);
    }
  });
});

describe('CU-25 · A5 validación estructural', () => {
  it('junta todos los errores, cada uno con su campo', () => {
    const r = validarPlantillaPi({
      titulo: '  ',
      campos: [campo(), campo({ etiqueta: '' }), campo({ clave: 'Con Espacio' }), campo({ clave: 'clima', tipo: 'single_choice', opciones: ['Sí', ' sí ', ''] })],
      declaracionPrivacidad: false,
      soloNucleo: false,
    });
    expect(r.errores.map((e) => e.campo)).toEqual([null, 1, 1, 2, 3, null]);
    expect(r.errores[2]!.mensaje).toContain('repetida');
  });
  it('A3: cero campos solo con confirmación del núcleo fijo', () => {
    const base = { titulo: 'Solo núcleo', campos: [], declaracionPrivacidad: true };
    expect(validarPlantillaPi({ ...base, soloNucleo: false }).errores).toHaveLength(1);
    expect(validarPlantillaPi({ ...base, soloNucleo: true }).errores).toEqual([]);
  });
  it('normaliza opciones (sin vacías ni repetidas) y las anula en tipos que no son de selección', () => {
    const r = validarPlantillaPi({
      titulo: 'T',
      campos: [campo({ clave: 'a', tipo: 'multi_choice', opciones: [' A ', 'b', 'a'] }), campo({ clave: 'b', tipo: 'boolean', opciones: ['x', 'y'] })],
      declaracionPrivacidad: true,
      soloNucleo: false,
    });
    expect(r.campos.map((c) => c.opciones)).toEqual([['A', 'b'], null]);
  });
});

describe('CU-25 · utilidades', () => {
  it('clave sugerida desde la etiqueta', () => expect(claveDesdeEtiqueta('¿Hubo trabajo en equipo?')).toBe('hubo_trabajo_en_equipo'));
  it('resumen de cambios por clave (RNF-06)', () => {
    const a = [campo({ clave: 'x' }), campo({ clave: 'y' })].map((c) => ({ ...c, opciones: null }));
    const b = [{ ...a[0]!, obligatorio: false }, { ...campo({ clave: 'z' }), opciones: null }];
    expect(resumenCambiosPi(a, b)).toEqual({ agregados: ['z'], quitados: ['y'], modificados: ['x'] });
  });
});
