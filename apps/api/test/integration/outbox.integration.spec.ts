import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EmailFakeAdapter } from '../../src/platform/email/adapters/email-fake.adapter';
import { EMAIL_PROVIDER } from '../../src/platform/email/email-provider.port';
import { OutboxWorker } from '../../src/platform/outbox/outbox-worker';
import { type CtxApp, levantarApp } from './helpers/app';

const PW = 'Correcta-bateria-caballo-grapa9';

let ctx: CtxApp;

beforeAll(async () => {
  ctx = await levantarApp();
});

afterAll(async () => {
  await ctx?.detener();
});

describe('CU-E05 · Worker de outbox', () => {
  it('procesa los emails pendientes y los marca enviados (con el adapter fake)', async () => {
    const email = `${randomUUID()}@escuela.edu.ar`;
    await ctx.request
      .post('/api/v1/auth/registro')
      .send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'María Pérez', acepta_terminos: true });

    const antes = await ctx.pg.query(
      `SELECT status, subject, body FROM outbox_emails WHERE recipient = $1`,
      [email],
    );
    expect(antes.rows[0]?.status).toBe('pending');
    // El mensaje se encola YA renderizado: la fila es el correo, no una receta para armarlo.
    expect(antes.rows[0]?.subject).toBe('Verificá tu cuenta en Acalud');
    expect(antes.rows[0]?.body).toContain('/verificar?token=');

    const worker = ctx.app.get(OutboxWorker);
    const enviados = await worker.procesar();
    expect(enviados).toBeGreaterThan(0);

    const despues = await ctx.pg.query(
      `SELECT status, sent_at FROM outbox_emails WHERE recipient = $1`,
      [email],
    );
    expect(despues.rows[0]?.status).toBe('sent');
    expect(despues.rows[0]?.sent_at).not.toBeNull();
  });

  it('V119: a un dominio reservado (.test) no lo manda; lo marca failed con el motivo y no lo reintenta', async () => {
    const recipient = `${randomUUID()}@demo.acalud.test`;
    const { rows } = await ctx.pg.query<{ id: string }>(
      `INSERT INTO outbox_emails (template, recipient, subject, body) VALUES ('prueba', $1, 'Asunto', 'Cuerpo') RETURNING id`,
      [recipient],
    );
    const worker = ctx.app.get(OutboxWorker);
    const fake = ctx.app.get<EmailFakeAdapter>(EMAIL_PROVIDER);
    await worker.procesar();
    const fila = await ctx.pg.query(`SELECT status, attempts, last_error, sent_at FROM outbox_emails WHERE id = $1`, [rows[0]!.id]);
    expect(fila.rows[0]).toMatchObject({ status: 'failed', attempts: 6, sent_at: null, last_error: expect.stringContaining('RFC 2606') });
    expect(fake.enviados.some((e) => e.destinatario === recipient)).toBe(false);
    await worker.procesar();
    expect((await ctx.pg.query(`SELECT attempts FROM outbox_emails WHERE id = $1`, [rows[0]!.id])).rows[0].attempts).toBe(6);
  });
});

