import { describe, expect, it } from 'vitest';
import { esBot, validarContacto } from '../../src/modules/contacto/domain/contacto';
import { DatosContactoInvalidos, destinoContacto, EnviarContacto } from '../../src/modules/contacto/application/enviar-contacto';
import type { EmailContactoEncolado } from '../../src/modules/contacto/domain/ports/outbox.port';
import { renderizar } from '../../src/platform/outbox/plantillas';

const VALIDO = { nombre: ' Ana Gómez ', correo: 'Ana@Escuela.edu.ar', motivo: 'escuela', mensaje: 'Queremos sumar la ludoteca.' };

function outboxEnMemoria() {
  const encolados: EmailContactoEncolado[] = [];
  return { encolados, encolar: async (e: EmailContactoEncolado) => void encolados.push(e) };
}

describe('V136 · formulario de contacto', () => {
  it('acepta un mensaje válido, recorta espacios y normaliza el correo', () => {
    const r = validarContacto(VALIDO);
    expect(r).toEqual({ ok: true, datos: { nombre: 'Ana Gómez', correo: 'ana@escuela.edu.ar', motivo: 'escuela', mensaje: 'Queremos sumar la ludoteca.' } });
  });

  it('devuelve un error por cada campo inválido', () => {
    const r = validarContacto({ nombre: 'A', correo: 'sin-arroba', motivo: 'otro', mensaje: 'corto' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.map((e) => e.campo)).toEqual(['nombre', 'correo', 'motivo', 'mensaje']);
  });

  it('rechaza saltos de línea en el nombre y mensajes de más de 2000 caracteres', () => {
    const r = validarContacto({ ...VALIDO, nombre: 'Ana\nBcc: otro@x.com', mensaje: 'x'.repeat(2001) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.map((e) => e.campo)).toEqual(['nombre', 'mensaje']);
  });

  it('la trampa detecta bots solo si el campo invisible viene con algo', () => {
    expect(esBot({ sitio_web: 'http://spam' })).toBe(true);
    expect(esBot({ sitio_web: '   ' })).toBe(false);
    expect(esBot({})).toBe(false);
  });

  it('encola el email para la casilla de Acalud con el motivo legible', async () => {
    const outbox = outboxEnMemoria();
    await new EnviarContacto(outbox, 'equipo@acalud.com.ar').ejecutar(VALIDO);
    expect(outbox.encolados).toHaveLength(1);
    expect(outbox.encolados[0]).toMatchObject({
      tipo: 'contacto_recibido',
      destinatario: 'equipo@acalud.com.ar',
      payload: { motivo: 'Mi escuela quiere sumarse', correo: 'ana@escuela.edu.ar' },
    });
  });

  it('un bot recibe el mismo resultado pero no se encola nada', async () => {
    const outbox = outboxEnMemoria();
    await new EnviarContacto(outbox, 'equipo@acalud.com.ar').ejecutar({ ...VALIDO, sitio_web: 'x' });
    expect(outbox.encolados).toHaveLength(0);
  });

  it('datos inválidos lanzan el error con los campos y no encolan', async () => {
    const outbox = outboxEnMemoria();
    await expect(new EnviarContacto(outbox, 'x@acalud.com.ar').ejecutar({ ...VALIDO, correo: 'mal' })).rejects.toBeInstanceOf(
      DatosContactoInvalidos,
    );
    expect(outbox.encolados).toHaveLength(0);
  });

  it('el destino sale de CONTACTO_DESTINO, si no del remitente, y en local de un dominio reservado', () => {
    expect(destinoContacto({ CONTACTO_DESTINO: 'a@x.com', EMAIL_FROM: 'b@x.com' })).toBe('a@x.com');
    expect(destinoContacto({ EMAIL_FROM: 'b@x.com' })).toBe('b@x.com');
    expect(destinoContacto({ EMAIL_SMTP_USER: 'c@x.com' })).toBe('c@x.com');
    expect(destinoContacto({})).toBe('contacto@acalud.test');
    expect(destinoContacto({ EMAIL_FROM: 'Acalud <no-reply@acalud.com.ar>' })).toBe('no-reply@acalud.com.ar');
  });

  it('la plantilla escapa el HTML del visitante y deja el asunto en una sola línea', () => {
    const p = renderizar('contacto_recibido', {
      nombre: '<b>Ana</b>',
      correo: 'ana@x.com',
      motivo: 'Consulta general',
      mensaje: 'Hola\n<script>alert(1)</script>',
    });
    expect(p).not.toBeNull();
    expect(p!.html).not.toContain('<script>');
    expect(p!.html).toContain('&lt;script&gt;');
    expect(p!.html).toContain('Hola<br>');
    expect(p!.asunto).not.toMatch(/[\r\n]/);
  });
});
