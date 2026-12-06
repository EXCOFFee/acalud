import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-06 (v2) · Cambiar correo electrónico, contra la app REAL + PostgreSQL real (Testcontainers).
const PW = 'Correcta-bateria-caballo-grapa9';

let ctx: CtxApp;

beforeAll(async () => {
  ctx = await levantarApp();
});

afterAll(async () => {
  await ctx?.detener();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

function emailNuevo(): string {
  return `${randomUUID()}@escuela.edu.ar`;
}

async function registrarYLoguear(contrasena = PW): Promise<{ token: string; email: string; id: string }> {
  const email = emailNuevo();
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena, confirmar_contrasena: contrasena, nombre_completo: 'N A', acepta_terminos: true });
  const login = await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena });
  const fila = await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email]);
  return { token: login.body.token as string, email, id: fila.rows[0]?.id as string };
}

function pedir(token: string, nuevo: string, extra: Record<string, unknown> = {}) {
  return ctx.request
    .post('/api/v1/me/cambio-correo')
    .set(bearer(token))
    .send({ nuevo_email: nuevo, confirmar_email: nuevo, contrasena: PW, ...extra });
}

async function tomarTokenCambio(destinatario: string): Promise<string> {
  const r = await ctx.pg.query<{ body: string }>(
    `SELECT body FROM outbox_emails
      WHERE recipient = $1 AND template = 'cambio_email_verificacion'
      ORDER BY created_at DESC LIMIT 1`,
    [destinatario],
  );
  const enlace = /[?&]token=([^"&\s]+)/.exec(r.rows[0]?.body ?? '');
  return enlace === null ? '' : decodeURIComponent(enlace[1] as string);
}

async function contarOutbox(template: string, destinatario: string): Promise<number> {
  const r = await ctx.pg.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM outbox_emails WHERE template = $1 AND recipient = $2`,
    [template, destinatario],
  );
  return r.rows[0]?.n ?? 0;
}

async function contarAuditoria(accion: string, id: string): Promise<number> {
  const r = await ctx.pg.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM audit_log WHERE action = $1 AND entity_id = $2 AND module = 'auth'`,
    [accion, id],
  );
  return r.rows[0]?.n ?? 0;
}

const confirmar = (token: string) => ctx.request.post('/api/v1/auth/cambio-correo/confirmar').send({ token });

describe('CU-06 · Cambiar correo electrónico', () => {
  it('flujo principal: pide el cambio, el correo actual sigue vigente, confirma y se cierran las sesiones', async () => {
    const { token, email, id } = await registrarYLoguear();
    const nuevo = emailNuevo();

    const solicitud = await pedir(token, nuevo);
    expect(solicitud.status).toBe(202);
    expect(solicitud.body.mensaje).toContain(nuevo);
    expect(solicitud.body.mensaje).toContain('Tu correo actual seguirá vigente');

    // RN-06.2: hasta confirmar, el correo no cambia.
    expect((await ctx.request.get('/api/v1/me').set(bearer(token))).body.email).toBe(email);
    // Paso 7 / RN-06.4: enlace al correo nuevo y aviso de seguridad al actual.
    expect(await contarOutbox('cambio_email_verificacion', nuevo)).toBe(1);
    expect(await contarOutbox('cambio_email_aviso_actual', email)).toBe(1);
    expect(await contarAuditoria('email_change_requested', id)).toBe(1);

    // Paso 2: la pantalla ve la solicitud pendiente.
    const vista = await ctx.request.get('/api/v1/me/cambio-correo').set(bearer(token));
    expect(vista.status).toBe(200);
    expect(vista.body.email_actual).toBe(email);
    expect(vista.body.pendiente.nuevo_email).toBe(nuevo);

    const r = await confirmar(await tomarTokenCambio(nuevo));
    expect(r.status).toBe(200);
    expect(r.body.email).toBe(nuevo);
    expect(r.body.mensaje).toContain(nuevo);

    // Paso 12: todas las sesiones previas quedan revocadas.
    expect((await ctx.request.get('/api/v1/me').set(bearer(token))).status).toBe(401);
    // El correo nuevo ya es el de ingreso y el viejo no.
    expect((await ctx.request.post('/api/v1/auth/sesion').send({ email: nuevo, contrasena: PW })).status).toBe(200);
    expect((await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).status).toBe(401);

    const fila = await ctx.pg.query(`SELECT email_verified FROM users WHERE id = $1`, [id]);
    expect(fila.rows[0]?.email_verified).toBe(true);
    // RN-06.4: confirmación a ambas casillas. RN-06.3: mismo users.id.
    expect(await contarOutbox('cambio_email_confirmado_anterior', email)).toBe(1);
    expect(await contarOutbox('cambio_email_confirmado_nuevo', nuevo)).toBe(1);
    expect(await contarAuditoria('email_changed', id)).toBe(1);
    // La auditoría no guarda el enlace ni la contraseña.
    const aud = await ctx.pg.query<{ new_values: unknown }>(`SELECT new_values FROM audit_log WHERE action = 'email_changed' AND entity_id = $1`, [id]);
    expect(JSON.stringify(aud.rows[0]?.new_values)).not.toContain(PW);
  });

  it('A1: sin sesión, todas las rutas de /me/cambio-correo responden 401', async () => {
    expect((await ctx.request.get('/api/v1/me/cambio-correo')).status).toBe(401);
    expect((await ctx.request.post('/api/v1/me/cambio-correo').send({ nuevo_email: emailNuevo(), confirmar_email: emailNuevo(), contrasena: PW })).status).toBe(401);
    expect((await ctx.request.post('/api/v1/me/cambio-correo/reenvio')).status).toBe(401);
    expect((await ctx.request.delete('/api/v1/me/cambio-correo')).status).toBe(401);
  });

  it('A2: contraseña actual incorrecta → 401, queda auditado y no se envía nada', async () => {
    const { token, id } = await registrarYLoguear();
    const nuevo = emailNuevo();
    const res = await pedir(token, nuevo, { contrasena: 'incorrecta-esta-contrasena' });
    expect(res.status).toBe(401);
    expect(res.body.detail).toBe('La contraseña actual ingresada es incorrecta.');
    expect(await contarOutbox('cambio_email_verificacion', nuevo)).toBe(0);
    expect(await contarAuditoria('email_change_invalid_password', id)).toBe(1);
  });

  it('A2: tras 5 contraseñas erróneas el pedido se bloquea, aun con la contraseña correcta (429)', async () => {
    const { token } = await registrarYLoguear();
    const nuevo = emailNuevo();
    for (let i = 0; i < 5; i += 1) expect((await pedir(token, nuevo, { contrasena: 'mala-contrasena-1' })).status).toBe(401);
    const bloqueado = await pedir(token, nuevo);
    expect(bloqueado.status).toBe(429);
    expect(await contarOutbox('cambio_email_verificacion', nuevo)).toBe(0);
  });

  it('A3: correo igual al actual, inválido o con confirmación distinta → 422 con un mensaje por campo', async () => {
    const { token, email } = await registrarYLoguear();
    const igual = await pedir(token, email);
    expect(igual.status).toBe(422);
    expect(igual.body.errores).toEqual([{ campo: 'nuevo_email', mensaje: 'El nuevo correo debe ser diferente al correo actual.' }]);

    const invalido = await pedir(token, 'esto-no-es-un-correo');
    expect(invalido.body.errores.map((e: { campo: string }) => e.campo)).toContain('nuevo_email');

    const distinto = await pedir(token, emailNuevo(), { confirmar_email: emailNuevo() });
    expect(distinto.status).toBe(422);
    expect(distinto.body.errores).toEqual([{ campo: 'confirmar_email', mensaje: 'Los correos ingresados no coinciden.' }]);
  });

  it('A4: correo ya asociado a otra cuenta → 422 con el texto del CU, sin enviar nada', async () => {
    const otro = await registrarYLoguear();
    const { token } = await registrarYLoguear();
    const res = await pedir(token, otro.email);
    expect(res.status).toBe(422);
    expect(res.body.detail).toBe('No es posible utilizar ese correo electrónico porque ya se encuentra asociado a otra cuenta.');
    expect(await contarOutbox('cambio_email_verificacion', otro.email)).toBe(0);
  });

  it('A4: si otra cuenta toma el correo antes de confirmar → 409, el enlace queda invalidado y el correo no cambia', async () => {
    const { token, email } = await registrarYLoguear();
    const nuevo = emailNuevo();
    await pedir(token, nuevo);
    const enlace = await tomarTokenCambio(nuevo);

    // Otra persona registra ese correo en el ínterin.
    await ctx.request.post('/api/v1/auth/registro').send({ email: nuevo, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Otra Persona', acepta_terminos: true });

    const r = await confirmar(enlace);
    expect(r.status).toBe(409);
    expect(r.body.detail).toContain('dejó de estar disponible');
    expect((await confirmar(enlace)).status).toBe(410); // ya no sirve
    const fila = await ctx.pg.query(`SELECT email FROM users WHERE email = $1`, [email]);
    expect(fila.rowCount).toBe(1); // la cuenta original conserva su correo
  });

  it('A5: enlace vencido, usado o inexistente → 410 y el correo sigue igual', async () => {
    const { token, email } = await registrarYLoguear();
    const nuevo = emailNuevo();
    await pedir(token, nuevo);
    const enlace = await tomarTokenCambio(nuevo);

    await ctx.pg.query(`UPDATE auth_tokens SET expires_at = now() - interval '1 minute', created_at = now() - interval '25 hours' WHERE target_email = $1`, [nuevo]);
    const vencido = await confirmar(enlace);
    expect(vencido.status).toBe(410);
    expect(vencido.body.detail).toContain('venció o ya fue utilizado');
    expect((await ctx.request.get('/api/v1/me').set(bearer(token))).body.email).toBe(email);
    expect((await confirmar('no-existe')).status).toBe(410);

    // De un solo uso.
    const otro = await registrarYLoguear();
    const nuevo2 = emailNuevo();
    await pedir(otro.token, nuevo2);
    const enlace2 = await tomarTokenCambio(nuevo2);
    expect((await confirmar(enlace2)).status).toBe(200);
    expect((await confirmar(enlace2)).status).toBe(410);
  });

  it('A5: una cuenta desactivada no puede confirmar el cambio', async () => {
    const { token, id } = await registrarYLoguear();
    const nuevo = emailNuevo();
    await pedir(token, nuevo);
    await ctx.pg.query(`UPDATE users SET is_active = FALSE WHERE id = $1`, [id]);
    expect((await confirmar(await tomarTokenCambio(nuevo))).status).toBe(410);
  });

  it('A6: cancelar la solicitud pendiente invalida el enlace y queda auditado', async () => {
    const { token, id } = await registrarYLoguear();
    const nuevo = emailNuevo();
    await pedir(token, nuevo);
    const enlace = await tomarTokenCambio(nuevo);

    const r = await ctx.request.delete('/api/v1/me/cambio-correo').set(bearer(token));
    expect(r.status).toBe(200);
    expect((await ctx.request.get('/api/v1/me/cambio-correo').set(bearer(token))).body.pendiente).toBeNull();
    expect((await confirmar(enlace)).status).toBe(410);
    expect(await contarAuditoria('email_change_cancelled', id)).toBe(1);
  });

  it('reenviar: emite un enlace nuevo para la misma dirección y anula el anterior', async () => {
    const { token } = await registrarYLoguear();
    const nuevo = emailNuevo();
    await pedir(token, nuevo);
    const primero = await tomarTokenCambio(nuevo);

    const re = await ctx.request.post('/api/v1/me/cambio-correo/reenvio').set(bearer(token));
    expect(re.status).toBe(202);
    expect(await contarOutbox('cambio_email_verificacion', nuevo)).toBe(2);
    expect((await confirmar(primero)).status).toBe(410);
    expect((await confirmar(await tomarTokenCambio(nuevo))).status).toBe(200);
  });

  it('reenviar sin solicitud pendiente → 410', async () => {
    const { token } = await registrarYLoguear();
    expect((await ctx.request.post('/api/v1/me/cambio-correo/reenvio').set(bearer(token))).status).toBe(410);
  });

  it('RN-06.5: una segunda solicitud invalida el enlace de la primera', async () => {
    const { token } = await registrarYLoguear();
    const primero = emailNuevo();
    const segundo = emailNuevo();
    await pedir(token, primero);
    const enlace1 = await tomarTokenCambio(primero);
    await pedir(token, segundo);
    expect((await confirmar(enlace1)).status).toBe(410);
    expect((await confirmar(await tomarTokenCambio(segundo))).status).toBe(200);
  });

  it('A7: demasiadas solicitudes seguidas → 429', async () => {
    const { token } = await registrarYLoguear();
    process.env['ACALUD_LIMITE_CAMBIO_CORREO_POR_HORA'] = '2';
    try {
      expect((await pedir(token, emailNuevo())).status).toBe(202);
      expect((await pedir(token, emailNuevo())).status).toBe(202);
      const tercera = await pedir(token, emailNuevo());
      expect(tercera.status).toBe(429);
    } finally {
      process.env['ACALUD_LIMITE_CAMBIO_CORREO_POR_HORA'] = '100000';
    }
  });
});
