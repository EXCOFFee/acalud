import { describe, expect, it } from 'vitest';
import { contrasenaDeAltaValida } from '../../src/modules/identidad/domain/contrasena';
import { validarRegistro } from '../../src/modules/identidad/domain/registro';

const OK = { nombre_completo: '  María   Pérez ', email: ' Maria@Escuela.edu.ar ', contrasena: 'Abcdef12', confirmar_contrasena: 'Abcdef12', acepta_terminos: true };

describe('CU-01 v2 · validación del alta', () => {
  it('normaliza el nombre (espacios) y devuelve los datos limpios', () => {
    const r = validarRegistro(OK);
    expect(r).toEqual({ ok: true, datos: { nombreCompleto: 'María Pérez', email: 'Maria@Escuela.edu.ar', contrasena: 'Abcdef12' } });
  });

  it('política de contraseña: 8–128, mayúscula, minúscula y número', () => {
    expect(contrasenaDeAltaValida('Abcdef12')).toBe(true);
    expect(contrasenaDeAltaValida('Abcde12')).toBe(false); // 7
    expect(contrasenaDeAltaValida('abcdef12')).toBe(false); // sin mayúscula
    expect(contrasenaDeAltaValida('ABCDEF12')).toBe(false); // sin minúscula
    expect(contrasenaDeAltaValida('Abcdefgh')).toBe(false); // sin número
    expect(contrasenaDeAltaValida('Ab1' + 'x'.repeat(125))).toBe(true); // 128
    expect(contrasenaDeAltaValida('Ab1' + 'x'.repeat(126))).toBe(false); // 129
    expect(contrasenaDeAltaValida('Ñandú2024')).toBe(true); // mayúscula y minúscula Unicode
  });

  it('largo del nombre: 3 a 150 caracteres', () => {
    expect(validarRegistro({ ...OK, nombre_completo: 'Al' }).ok).toBe(false);
    expect(validarRegistro({ ...OK, nombre_completo: 'Ana' }).ok).toBe(true);
    expect(validarRegistro({ ...OK, nombre_completo: 'a'.repeat(150) }).ok).toBe(true);
    expect(validarRegistro({ ...OK, nombre_completo: 'a'.repeat(151) }).ok).toBe(false);
    expect(validarRegistro({ ...OK, nombre_completo: 42 }).ok).toBe(false);
  });

  it('informa un error por campo, sin cortar en el primero', () => {
    const r = validarRegistro({ nombre_completo: '', email: 'x', contrasena: 'a', confirmar_contrasena: 'b', acepta_terminos: 'true' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.map((e) => e.campo)).toEqual(['nombre_completo', 'email', 'contrasena', 'confirmar_contrasena', 'acepta_terminos']);
  });

  it('los términos exigen el booleano true (un texto "true" no vale)', () => {
    expect(validarRegistro({ ...OK, acepta_terminos: 'true' }).ok).toBe(false);
    expect(validarRegistro({ ...OK, acepta_terminos: undefined }).ok).toBe(false);
  });
});
