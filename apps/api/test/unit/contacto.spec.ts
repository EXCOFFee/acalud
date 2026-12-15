import { EventEmitter } from 'node:events';
import type { ExecutionContext, HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { esBot, validarContacto } from '../../src/modules/contacto/domain/contacto';
import {
  avisoDestinoContacto,
  DatosContactoInvalidos,
  destinoContacto,
  EnviarContacto,
} from '../../src/modules/contacto/application/enviar-contacto';
import type { EmailContactoEncolado } from '../../src/modules/contacto/domain/ports/outbox.port';
import { renderizar } from '../../src/platform/outbox/plantillas';
import { OutboxWorker } from '../../src/platform/outbox/outbox-worker';
import { EmailFakeAdapter } from '../../src/platform/email/adapters/email-fake.adapter';
import { responderASeguro } from '../../src/platform/email/responder-a';
import { limiteDeTasa } from '../../src/platform/http/limite-de-tasa.guard';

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

describe('V140 · correcciones del code review', () => {
  it('rechaza como motivo las propiedades heredadas de Object', () => {
    for (const motivo of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      const r = validarContacto({ ...VALIDO, motivo });
      expect(r.ok, motivo).toBe(false);
      if (!r.ok) expect(r.errores.map((e) => e.campo)).toEqual(['motivo']);
    }
  });

  it('encola el email con el correo del visitante como Reply-To', async () => {
    const outbox = outboxEnMemoria();
    await new EnviarContacto(outbox, 'equipo@acalud.com.ar').ejecutar(VALIDO);
    expect(outbox.encolados[0]?.responderA).toBe('ana@escuela.edu.ar');
  });

  it('el worker manda el Reply-To solo si es una dirección simple', async () => {
    const filas = [
      { id: '1', recipient: 'equipo@acalud.com.ar', subject: 's', body: 'b', reply_to: 'ana@escuela.edu.ar', attempts: 0 },
      { id: '2', recipient: 'equipo@acalud.com.ar', subject: 's', body: 'b', reply_to: 'x@y.com\r\nBcc: z@w.com', attempts: 0 },
      { id: '3', recipient: 'equipo@acalud.com.ar', subject: 's', body: 'b', reply_to: null, attempts: 0 },
    ];
    const pool = { query: async (sql: string) => ({ rows: sql.trim().startsWith('SELECT') ? filas : [] }) };
    const email = new EmailFakeAdapter();
    await new OutboxWorker(pool as never, email).procesar();
    expect(email.enviados.map((e) => e.responder_a)).toEqual(['ana@escuela.edu.ar', undefined, undefined]);
  });

  it('responderASeguro descarta listas, nombres visibles y saltos de línea', () => {
    expect(responderASeguro('ana@escuela.edu.ar')).toBe('ana@escuela.edu.ar');
    for (const malo of ['a@b.com, c@d.com', 'Ana <a@b.com>', 'a@b.com\nBcc: c@d.com', 'sin-arroba', '', null, undefined]) {
      expect(responderASeguro(malo), String(malo)).toBeUndefined();
    }
  });

  it('avisa al arrancar si falta CONTACTO_DESTINO, y señala las casillas no-reply', () => {
    expect(avisoDestinoContacto({ CONTACTO_DESTINO: 'equipo@acalud.com.ar' })).toBeNull();
    const aviso = avisoDestinoContacto({ EMAIL_FROM: 'Acalud <no-reply@acalud.com.ar>' });
    expect(aviso).toContain('no-reply@acalud.com.ar');
    expect(aviso).toContain('nadie lee');
  });

  it('el asunto se corta por puntos de código: un emoji en el borde no queda partido', () => {
    const p = renderizar('contacto_recibido', { nombre: 'a'.repeat(200) + '😀', motivo: 'Consulta general', correo: 'a@b.com', mensaje: 'x' });
    const ultimo = p!.asunto.codePointAt(p!.asunto.length - 1)!;
    expect(ultimo >= 0xd800 && ultimo <= 0xdfff).toBe(false);
    const conEmoji = renderizar('contacto_recibido', { nombre: '😀'.repeat(200), motivo: 'M', correo: 'a@b.com', mensaje: 'x' });
    expect(Array.from(conEmoji!.asunto)).toHaveLength(150);
    expect(conEmoji!.asunto).not.toMatch(/[\uD800-\uDBFF]$/);
  });

  it('con soloExitos, los pedidos rechazados (4xx) no gastan el cupo y los aceptados sí', () => {
    process.env.ACALUD_LIMITE_PRUEBA_V140 = '2';
    const guard = limiteDeTasa({ nombre: 'prueba-v140', variableMax: 'ACALUD_LIMITE_PRUEBA_V140', maxPorDefecto: 2, ventanaMs: 60_000, soloExitos: true });
    const pedido = (estado: number): void => {
      const res = Object.assign(new EventEmitter(), { statusCode: estado, setHeader: () => undefined });
      const ctx = { switchToHttp: () => ({ getRequest: () => ({ ip: '10.0.0.1' }), getResponse: () => res }) } as unknown as ExecutionContext;
      guard.canActivate(ctx);
      res.emit('finish');
    };
    for (let i = 0; i < 5; i++) pedido(422); // cinco rechazos: no cuentan
    pedido(202);
    pedido(202); // dos aceptados: llegan al tope
    let estado: number | undefined;
    try {
      pedido(202);
    } catch (e) {
      estado = (e as HttpException).getStatus();
    }
    expect(estado).toBe(429);
    delete process.env.ACALUD_LIMITE_PRUEBA_V140;
  });
});
