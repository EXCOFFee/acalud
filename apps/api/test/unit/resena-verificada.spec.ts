import { describe, expect, it } from 'vitest';
import { RECORDATORIO_RN02, resolverRespaldo, sanearComentario, validarResena, type Respaldo } from '../../src/modules/comunidad/domain/resena-verificada';

const OK = { calificacion: 4, nivel_id: 'n1', comentario: 'Funcionó muy bien en el aula con cuarto grado.' };

describe('CU-15 · validarResena', () => {
  it('acepta una reseña válida y devuelve el comentario saneado', () => {
    expect(validarResena({ ...OK, comentario: `  ${OK.comentario}\t ` })).toEqual({ ok: true, datos: OK });
  });

  it('RN-15.3: menos de 15 caracteres reales (sin contar espacios de los bordes) → error', () => {
    const r = validarResena({ ...OK, comentario: '   muy bueno     ' });
    expect(r.ok).toBe(false);
  });

  it('calificación fuera de 1..5 o no entera y nivel vacío → un error por campo', () => {
    const r = validarResena({ calificacion: 6, nivel_id: '', comentario: OK.comentario });
    expect(r.ok ? [] : r.errores.map((e) => e.campo)).toEqual(['calificacion', 'nivel_id']);
    expect(validarResena({ ...OK, calificacion: 3.5 }).ok).toBe(false);
  });

  it('más de 1.500 caracteres → error', () => {
    expect(validarResena({ ...OK, comentario: 'a'.repeat(1501) }).ok).toBe(false);
  });

  it('A5 / RN-02: un DNI con o sin puntos se rechaza con el recordatorio; otros números no', () => {
    for (const dni of ['12345678', '1234567', '12.345.678', '3.456.789']) {
      const r = validarResena({ ...OK, comentario: `Lo jugó el alumno ${dni} sin problemas.` });
      expect(r.ok ? null : r.errores[0]?.mensaje, dni).toBe(RECORDATORIO_RN02);
    }
    for (const otro of ['1.500 alumnos', 'en 2026', 'de 4 a 6 jugadores', '123456789 piezas']) {
      expect(validarResena({ ...OK, comentario: `Muy bueno para el aula: ${otro}.` }).ok, otro).toBe(true);
    }
  });
});

describe('CU-15 · sanearComentario', () => {
  it('quita etiquetas HTML y caracteres de control, conserva los saltos de línea', () => {
    expect(sanearComentario('<b>Hola</b>\u0007 mundo\nsegunda línea')).toBe('Hola mundo\nsegunda línea');
  });
});

describe('CU-15 · resolverRespaldo', () => {
  const b2c: Respaldo = { tipo: 'b2c_order', pedido_id: 'o1', numero_pedido: 'ACA-1' };
  const esc: Respaldo = { tipo: 'b2b_ludoteca', institucion_id: 'i1', institucion: 'Escuela 1' };

  it('con un único respaldo no hace falta elegir', () => {
    expect(resolverRespaldo([b2c], undefined)).toBe(b2c);
  });
  it('con varios hay que elegir; la elección tiene que estar entre los posibles', () => {
    expect(resolverRespaldo([b2c, esc], undefined)).toBeNull();
    expect(resolverRespaldo([b2c, esc], { tipo: 'b2b_ludoteca', institucion_id: 'i1' })).toBe(esc);
    expect(resolverRespaldo([b2c, esc], { tipo: 'b2b_ludoteca', institucion_id: 'otra' })).toBeNull();
    expect(resolverRespaldo([esc], { tipo: 'b2c_order' })).toBeNull();
  });
});
