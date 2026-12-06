import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-04 (v2) · Recuperar contraseña, contra la app REAL + PostgreSQL real (Testcontainers).
const PW_VIEJA = 'Correcta-bateria-caballo-grapa9';
const PW_NUEVA = 'Nueva-fortaleza-tablero-2026';
const MENSAJE_GENERICO = 'Si el correo ingresado está registrado en Acalud, recibirás en instantes un enlace para restablecer tu contraseña.';
const MENSAJE_VENCIDO = 'Este enlace de recuperación venció o ya fue utilizado. Solicitá uno nuevo para continuar.';

let ctx: CtxApp;

beforeAll(async () => {
  ctx = await levantarApp();
});

afterAll(async () => {
  await ctx?.detener();
});

function emailNuevo(): string {
  return `${randomUUID()}@escuela.edu.ar`;
}

function registrar(email: string, contrasena = PW_VIEJA) {
  return ctx.request
    .post('/api/v1/auth/registro')
    .send({ email, contrasena, confirmar_contrasena: contrasena, nombre_completo: 'María Pérez', acepta_terminos: true });
}

const login = (email: string, contrasena: string) => ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena });
const solicitar = (email: string) => ctx.request.post('/api/v1/auth/recuperacion').send({ email });
const restablecer = (token: string, nueva = PW_NUEVA, confirmar = nueva) =>
  ctx.request.post('/api/v1/auth/recuperacion/restablecer').send({ token, contrasena_nueva: nueva, confirmar_contrasena: confirmar });
const validar = (token: string) => ctx.request.post('/api/v1/auth/recuperacion/validar').send({ token });

async function tomarToken(email: string): Promise<string> {
  // El token se lee del enlace del correo ya renderizado: es exactamente el que recibe el usuario.
  const r = await ctx.pg.query<{ body: string }>(
    `SELECT body FROM outbox_emails WHERE recipient = $1 AND template = 'recuperacion_password' ORDER BY created_at DESC LIMIT 1`,
    [email],
  );
  const enlace = /[?&]token=([^"&\s]+)/.exec(r.rows[0]?.body ?? '');
  return enlace === null ? '' : decodeURIComponent(enlace[1] as string);
}

async function solicitarYTomarToken(email: string): Promise<string> {
  await solicitar(email);
  return tomarToken(email);
}

const auditoria = (email: string, accion: string) =>
  ctx.pg.query<{ module: string; entity_type: string; new_values: Record<string, unknown> | null }>(
    `SELECT module, entity_type, new_values FROM audit_log WHERE action = $1 AND entity_id = (SELECT id FROM users WHERE email = $2)`,
    [accion, email],
  );

describe('CU-04 v2 · Recuperar contraseña', () => {
  it('flujo completo: enlace de 60 min guardado solo como hash, restablece, revoca sesiones y audita', async () => {
    const email = emailNuevo();
    await registrar(email);
    const sesionVieja = (await login(email, PW_VIEJA)).body.token as string;
    expect((await ctx.request.get('/api/v1/me').set('Authorization', `Bearer ${sesionVieja}`)).status).toBe(200);

    const pedido = await solicitar(email);
    expect(pedido.status).toBe(202);
    expect(pedido.body.mensaje).toBe(MENSAJE_GENERICO);

    const token = await tomarToken(email);
    expect(token.length).toBeGreaterThan(30);
    const fila = await ctx.pg.query<{ token_hash: string; token_type: string; target_email: string | null; vigencia_min: number }>(
      `SELECT token_hash, token_type::text, target_email, round(extract(epoch FROM (expires_at - created_at)) / 60)::int AS vigencia_min
         FROM auth_tokens WHERE user_id = (SELECT id FROM users WHERE email = $1) AND token_type = 'password_reset' AND used_at IS NULL`,
      [email],
    );
    expect(fila.rows).toHaveLength(1); // RN-04.3: uno solo vigente
    expect(fila.rows[0]).toMatchObject({ token_type: 'password_reset', target_email: null, vigencia_min: 60 });
    expect(fila.rows[0]?.token_hash).not.toBe(token); // RN-04.2: nunca el token en claro
    const pedidoAud = await auditoria(email, 'password_reset_requested');
    expect(pedidoAud.rows[0]).toMatchObject({ module: 'auth', entity_type: 'users' });

    expect((await validar(token)).status).toBe(200);
    const reset = await restablecer(token);
    expect(reset.status).toBe(200);
    expect(reset.body.mensaje).toBe('¡Contraseña actualizada con éxito! Iniciá sesión con tu nueva clave');

    expect((await login(email, PW_VIEJA)).status).toBe(401);
    expect((await login(email, PW_NUEVA)).status).toBe(200);
    // RN-04.4: la sesión que estaba abierta quedó revocada.
    expect((await ctx.request.get('/api/v1/me').set('Authorization', `Bearer ${sesionVieja}`)).status).toBe(401);

    const usado = await ctx.pg.query(`SELECT 1 FROM auth_tokens WHERE token_type = 'password_reset' AND used_at IS NOT NULL AND user_id = (SELECT id FROM users WHERE email = $1)`, [email]);
    expect(usado.rows).toHaveLength(1);
    expect((await auditoria(email, 'password_reset_completed')).rows[0]).toMatchObject({ module: 'auth', entity_type: 'users' });
    const aviso = await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE recipient = $1 AND template = 'recuperacion_confirmada'`, [email]);
    expect(aviso.rows).toHaveLength(1);
    // Decisión del usuario (V78): el enlace prueba que controla el correo, así que la cuenta queda verificada.
    const cuenta = await ctx.pg.query(`SELECT email_verified FROM users WHERE email = $1`, [email]);
    expect(cuenta.rows[0]?.email_verified).toBe(true);
  });

  it('RN-04.3 · pedir otro enlace invalida el anterior', async () => {
    const email = emailNuevo();
    await registrar(email);
    const primero = await solicitarYTomarToken(email);
    const segundo = await solicitarYTomarToken(email);
    expect(segundo).not.toBe(primero);
    expect((await restablecer(primero)).status).toBe(410);
    expect((await restablecer(segundo)).status).toBe(200);
  });

  it('A2 · correo inexistente: misma respuesta, sin enlace, sin correo, sin rastro de cuenta', async () => {
    const inexistente = `nadie-${randomUUID()}@nada.com`;
    const res = await solicitar(inexistente);
    expect(res.status).toBe(202);
    expect(res.body.mensaje).toBe(MENSAJE_GENERICO);
    const outbox = await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE recipient = $1`, [inexistente]);
    expect(outbox.rows).toHaveLength(0);
  });

  it('A2 · cuenta desactivada: misma respuesta, sin enlace ni correo, pero el intento queda auditado', async () => {
    const email = emailNuevo();
    await registrar(email);
    await ctx.pg.query(`UPDATE users SET is_active = false WHERE email = $1`, [email]);
    const res = await solicitar(email);
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ mensaje: MENSAJE_GENERICO });
    expect((await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE recipient = $1 AND template = 'recuperacion_password'`, [email])).rows).toHaveLength(0);
    expect((await ctx.pg.query(`SELECT 1 FROM auth_tokens WHERE user_id = (SELECT id FROM users WHERE email = $1) AND token_type = 'password_reset'`, [email])).rows).toHaveLength(0);
    const aud = await auditoria(email, 'password_reset_requested');
    expect(aud.rows).toHaveLength(1);
    expect(aud.rows[0]?.new_values).toMatchObject({ motivo: 'cuenta_desactivada', enlace_enviado: false });
  });

  it('A2 · existente e inexistente tardan lo mismo (piso de tiempo)', async () => {
    const email = emailNuevo();
    await registrar(email);
    process.env['ACALUD_RECUPERACION_PISO_MS'] = '300';
    try {
      const medir = async (correo: string) => {
        const t = Date.now();
        await solicitar(correo);
        return Date.now() - t;
      };
      expect(await medir(email)).toBeGreaterThanOrEqual(290);
      expect(await medir(`nadie-${randomUUID()}@nada.com`)).toBeGreaterThanOrEqual(290);
    } finally {
      process.env['ACALUD_RECUPERACION_PISO_MS'] = '0';
    }
  });

  it('A3 · enlace usado, vencido, inexistente o de una cuenta desactivada: 410 con el texto del CU', async () => {
    const email = emailNuevo();
    await registrar(email);
    const token = await solicitarYTomarToken(email);
    expect((await restablecer(token)).status).toBe(200);
    for (const r of [await restablecer(token), await validar(token), await validar('no-existe'), await restablecer('no-existe')]) {
      expect(r.status).toBe(410);
      expect(r.body.detail).toBe(MENSAJE_VENCIDO);
    }

    const otro = emailNuevo();
    await registrar(otro);
    const t2 = await solicitarYTomarToken(otro);
    await ctx.pg.query(`UPDATE auth_tokens SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 minute' WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [otro]);
    expect((await validar(t2)).status).toBe(410);
    expect((await restablecer(t2)).status).toBe(410);

    const desact = emailNuevo();
    await registrar(desact);
    const t3 = await solicitarYTomarToken(desact);
    await ctx.pg.query(`UPDATE users SET is_active = false WHERE email = $1`, [desact]);
    expect((await validar(t3)).status).toBe(410);
    expect((await restablecer(t3)).status).toBe(410);
    expect((await login(desact, PW_VIEJA)).status).toBe(403); // la cuenta sigue desactivada (CU-02 A4)
  });

  it('A4 · contraseña débil, distinta de la confirmación, filtrada o igual a la actual: 422 por campo y el enlace sigue sirviendo', async () => {
    const email = emailNuevo();
    await registrar(email);
    const token = await solicitarYTomarToken(email);

    const debil = await restablecer(token, 'corta');
    expect(debil.status).toBe(422);
    expect(debil.body.errores).toEqual([{ campo: 'contrasena_nueva', mensaje: expect.stringContaining('8 y 128') }]);

    const distinta = await restablecer(token, PW_NUEVA, `${PW_NUEVA}x`);
    expect(distinta.status).toBe(422);
    expect(distinta.body.errores).toEqual([{ campo: 'confirmar_contrasena', mensaje: 'Las contraseñas no coinciden.' }]);

    const filtrada = await restablecer(token, 'Password123');
    expect(filtrada.status).toBe(422);
    expect(filtrada.body.errores?.[0]?.campo).toBe('contrasena_nueva');

    const igual = await restablecer(token, PW_VIEJA); // RN-04.5
    expect(igual.status).toBe(422);
    expect(igual.body.errores).toEqual([{ campo: 'contrasena_nueva', mensaje: 'La nueva contraseña debe ser diferente de la que usabas hasta ahora.' }]);
    // Nada cambió: la contraseña vieja sigue valiendo y el enlace no se consumió.
    expect((await login(email, PW_VIEJA)).status).toBe(200);
    expect((await validar(token)).status).toBe(200);
    expect((await restablecer(token)).status).toBe(200);
  });

  it('el restablecimiento limpia el bloqueo por intentos fallidos (paso 14)', async () => {
    const email = emailNuevo();
    await registrar(email);
    for (let i = 0; i < 5; i++) await login(email, 'incorrecta-1A');
    expect((await login(email, PW_VIEJA)).status).toBe(423);
    const token = await solicitarYTomarToken(email);
    expect((await restablecer(token)).status).toBe(200);
    expect((await login(email, PW_NUEVA)).status).toBe(200);
  });

  it('RNF-03 · dos pedidos simultáneos con el mismo enlace: uno lo consume y el otro recibe 410', async () => {
    const email = emailNuevo();
    await registrar(email);
    const token = await solicitarYTomarToken(email);
    const [a, b] = await Promise.all([restablecer(token, 'Primera-clave-2026'), restablecer(token, 'Segunda-clave-2026')]);
    expect([a.status, b.status].sort()).toEqual([200, 410]);
  });

  it('A5 · más de 3 solicitudes en 15 minutos hacia un mismo correo: 429 con el texto del CU', async () => {
    const anterior = [process.env['ACALUD_LIMITE_RECUPERACION_POR_CORREO'], process.env['ACALUD_LIMITE_RECUPERACION_POR_IP']];
    process.env['ACALUD_LIMITE_RECUPERACION_POR_CORREO'] = '3';
    try {
      const email = emailNuevo();
      await registrar(email);
      const desde = (n: number) => ctx.request.post('/api/v1/auth/recuperacion').set('X-Forwarded-For', `198.51.100.${n}`).send({ email });
      expect((await desde(1)).status).toBe(202);
      expect((await desde(2)).status).toBe(202);
      expect((await desde(3)).status).toBe(202);
      const cuarta = await desde(4);
      expect(cuarta.status).toBe(429);
      expect(cuarta.body.detail).toBe('Realizaste demasiadas solicitudes seguidas. Esperá unos minutos antes de volver a intentarlo.');
      // El límite es por correo: otro correo desde esa misma IP sigue pasando.
      expect((await ctx.request.post('/api/v1/auth/recuperacion').set('X-Forwarded-For', '198.51.100.4').send({ email: emailNuevo() })).status).toBe(202);
    } finally {
      process.env['ACALUD_LIMITE_RECUPERACION_POR_CORREO'] = anterior[0] ?? '100000';
      process.env['ACALUD_LIMITE_RECUPERACION_POR_IP'] = anterior[1] ?? '100000';
    }
  });

  it('A5 · más de 3 solicitudes desde una misma IP, aunque cambie el correo: 429', async () => {
    const anterior = process.env['ACALUD_LIMITE_RECUPERACION_POR_IP'];
    process.env['ACALUD_LIMITE_RECUPERACION_POR_IP'] = '3';
    try {
      const desdeLaMisma = () => ctx.request.post('/api/v1/auth/recuperacion').set('X-Forwarded-For', '203.0.113.201').send({ email: emailNuevo() });
      for (let i = 0; i < 3; i++) expect((await desdeLaMisma()).status).toBe(202);
      expect((await desdeLaMisma()).status).toBe(429);
    } finally {
      process.env['ACALUD_LIMITE_RECUPERACION_POR_IP'] = anterior ?? '100000';
    }
  });

  it('A6 · correo con formato inválido: 422 con el mensaje en el campo email', async () => {
    for (const email of ['', 'sin-arroba', 'a@b', '  ']) {
      const r = await solicitar(email);
      expect(r.status).toBe(422);
      expect(r.body.errores?.[0]?.campo).toBe('email');
    }
  });

  it('el correo se normaliza: mayúsculas y espacios encuentran la misma cuenta', async () => {
    const email = emailNuevo();
    await registrar(email);
    await solicitar(`  ${email.toUpperCase()} `);
    const n = await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE recipient = $1 AND template = 'recuperacion_password'`, [email]);
    expect(n.rows).toHaveLength(1);
  });
});
