import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// Escenarios Gherkin de 1.1-A (registro y login) verificados contra la app REAL + PostgreSQL
// real (Testcontainers). Prohibido mockear la BD (ADR-002 / CLAUDE.md).

const CONTRASENA_OK = 'Correcta-bateria-caballo-grapa9';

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

function registrar(email: string, contrasena = CONTRASENA_OK) {
  return ctx.request
    .post('/api/v1/auth/registro')
    .send({ email, contrasena, confirmar_contrasena: contrasena, nombre_completo: 'María Pérez', acepta_terminos: true });
}


function login(email: string, contrasena = CONTRASENA_OK) {
  return ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena });
}

const cuerpoAlta = (email: string, extra: Record<string, unknown> = {}) => ({
  email,
  contrasena: CONTRASENA_OK,
  confirmar_contrasena: CONTRASENA_OK,
  nombre_completo: 'María Pérez',
  acepta_terminos: true,
  ...extra,
});
const alta = (cuerpo: Record<string, unknown>) => ctx.request.post('/api/v1/auth/registro').send(cuerpo);

describe('CU-01 v2 · Registrar Usuario', () => {
  it('crea la cuenta buyer sin verificar, abre la sesión por cookie HttpOnly y deja token, correo y auditoría', async () => {
    const email = emailNuevo();
    const res = await alta(cuerpoAlta(email, { email: `  ${email.toUpperCase()} ` }));
    expect(res.status).toBe(201);
    expect(res.body.mensaje).toBe('¡Cuenta creada con éxito! Te enviamos un correo para verificar tu dirección');
    expect(res.body.capacidades_limitadas).toBe(true);
    expect(typeof res.body.token).toBe('string');
    const cookie = (res.headers['set-cookie'] as unknown as string[] | undefined)?.find((c) => c.startsWith('acalud_sesion='));
    expect(cookie?.toLowerCase()).toContain('httponly');

    // RN-01.1 / RN-01.2: rol buyer, correo normalizado en minúsculas, sin verificar, con último acceso.
    const u = await ctx.pg.query<{ role: string; email_verified: boolean; full_name: string; last_login: Date | null; hash: string }>(
      `SELECT role::text AS role, email_verified, full_name, last_login, password_hash AS hash FROM users WHERE email = $1`,
      [email],
    );
    expect(u.rows[0]).toMatchObject({ role: 'buyer', email_verified: false, full_name: 'María Pérez' });
    expect(u.rows[0]?.last_login).not.toBeNull();
    expect(u.rows[0]?.hash).not.toContain(CONTRASENA_OK); // RN-01.3

    // La sesión devuelta sirve: el token autentica /me.
    const me = await ctx.request.get('/api/v1/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(email);

    // RN-01.3 / RNF-06: token de verificación hasheado + auditoría user_registered (módulo auth, con los términos).
    const tok = await ctx.pg.query<{ token_hash: string; purpose: string; vigencia_h: number }>(
      `SELECT token_hash, token_type::text AS purpose, round(extract(epoch FROM (expires_at - created_at)) / 3600)::int AS vigencia_h
         FROM auth_tokens WHERE user_id = (SELECT id FROM users WHERE email = $1)`,
      [email],
    );
    expect(tok.rows).toHaveLength(1);
    expect(tok.rows[0]).toMatchObject({ purpose: 'email_verification', vigencia_h: 24 });
    const evento = await ctx.pg.query<{ module: string; entity_type: string; new_values: { terminos_aceptados: boolean; terminos_version: string } }>(
      `SELECT module, entity_type, new_values FROM audit_log WHERE action = 'user_registered' AND entity_id = (SELECT id FROM users WHERE email = $1)`,
      [email],
    );
    expect(evento.rows).toHaveLength(1);
    expect(evento.rows[0]).toMatchObject({ module: 'auth', entity_type: 'users' });
    expect(evento.rows[0]?.new_values.terminos_aceptados).toBe(true);
    expect(evento.rows[0]?.new_values.terminos_version).toBe('1.0'); // V89

    const outbox = await ctx.pg.query<{ template: string; body: string }>(`SELECT template, body FROM outbox_emails WHERE recipient = $1`, [email]);
    expect(outbox.rows.map((r) => r.template)).toEqual(['verificacion_email']);
    expect(outbox.rows[0]?.body).not.toContain(tok.rows[0]!.token_hash); // el hash no viaja en el correo
  });

  it('A2 · un correo ya registrado (aunque cambie mayúsculas) responde 409 con el texto del CU y no crea otra cuenta', async () => {
    const email = emailNuevo();
    expect((await alta(cuerpoAlta(email))).status).toBe(201);
    const otra = await alta(cuerpoAlta(email.toUpperCase()));
    expect(otra.status).toBe(409);
    expect(otra.body.type).toBe('urn:acalud:problema:correo-registrado');
    expect(otra.body.detail).toBe('Ya existe una cuenta registrada con ese correo electrónico. Podés iniciar sesión o recuperar tu contraseña.');
    expect(otra.headers['set-cookie']).toBeUndefined();
    const n = await ctx.pg.query(`SELECT count(*)::int AS n FROM users WHERE lower(email) = $1`, [email]);
    expect(n.rows[0]?.n).toBe(1);
  });

  it('A2 · dos altas simultáneas con el mismo correo: una crea y la otra recibe 409 (nunca un 500)', async () => {
    const email = emailNuevo();
    const [x, y] = await Promise.all([alta(cuerpoAlta(email)), alta(cuerpoAlta(email))]);
    expect([x.status, y.status].sort()).toEqual([201, 409]);
    const n = await ctx.pg.query(`SELECT count(*)::int AS n FROM users WHERE email = $1`, [email]);
    expect(n.rows[0]?.n).toBe(1);
  });

  it('A3 · valida cada campo y devuelve un mensaje por campo; no crea nada', async () => {
    const email = emailNuevo();
    const res = await alta({ email: 'no-es-un-correo', contrasena: 'corta', confirmar_contrasena: 'otra', nombre_completo: 'Al', acepta_terminos: false });
    expect(res.status).toBe(422);
    expect(res.body.type).toBe('urn:acalud:problema:registro-invalido');
    const campos = (res.body.errores as { campo: string }[]).map((e) => e.campo).sort();
    expect(campos).toEqual(['acepta_terminos', 'confirmar_contrasena', 'contrasena', 'email', 'nombre_completo']);

    // Cada regla de contraseña por separado: mayúscula, minúscula, número y largo.
    for (const pw of ['sinmayuscula1', 'SINMINUSCULA1', 'SinNumeroAlguno', 'Ab1cdef']) {
      const r = await alta(cuerpoAlta(email, { contrasena: pw, confirmar_contrasena: pw }));
      expect(r.status, pw).toBe(422);
      expect((r.body.errores as { campo: string }[]).map((e) => e.campo)).toEqual(['contrasena']);
    }
    // Casilla de términos ausente y contraseñas distintas.
    expect(((await alta(cuerpoAlta(email, { acepta_terminos: undefined }))).body.errores as { campo: string }[])[0]?.campo).toBe('acepta_terminos');
    expect(((await alta(cuerpoAlta(email, { confirmar_contrasena: 'Otra-clave-distinta1' }))).body.errores as { campo: string }[])[0]?.campo).toBe('confirmar_contrasena');
    const n = await ctx.pg.query(`SELECT count(*)::int AS n FROM users WHERE email = $1`, [email]);
    expect(n.rows[0]?.n).toBe(0);
  });

  it('acepta una contraseña de 8 caracteres con mayúscula, minúscula y número (mínimo del CU)', async () => {
    expect((await alta(cuerpoAlta(emailNuevo(), { contrasena: 'Abcdef12', confirmar_contrasena: 'Abcdef12' }))).status).toBe(201);
  });

  it('una contraseña de la lista de filtradas se rechaza con 422 y no crea cuenta', async () => {
    const email = emailNuevo();
    const res = await alta(cuerpoAlta(email, { contrasena: 'Password12345', confirmar_contrasena: 'Password12345' }));
    expect(res.status).toBe(422);
    expect((res.body.errores as { campo: string }[])[0]?.campo).toBe('contrasena');
    const n = await ctx.pg.query(`SELECT count(*)::int AS n FROM users WHERE email = $1`, [email]);
    expect(n.rows[0]?.n).toBe(0);
  });

  it('RN-01.1 · no hay forma de autoasignarse admin ni membresías por el formulario', async () => {
    const email = emailNuevo();
    const res = await alta(cuerpoAlta(email, { role: 'admin', global_role: 'admin', es_admin: true }));
    expect(res.status).toBe(201);
    const u = await ctx.pg.query<{ role: string }>(`SELECT role::text AS role FROM users WHERE email = $1`, [email]);
    expect(u.rows[0]?.role).toBe('buyer');
    const m = await ctx.pg.query(`SELECT 1 FROM institution_members WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [email]);
    expect(m.rows).toHaveLength(0);
  });

  it('V90 · campo trampa con texto: 422 genérico, no crea la cuenta y deja auditoría sin el correo', async () => {
    const email = emailNuevo();
    const res = await alta(cuerpoAlta(email, { sitio_web: 'http://spam.example', ms_formulario: 9000 }));
    expect(res.status).toBe(422);
    expect(res.body.type).toBe('urn:acalud:problema:registro-bloqueado');
    expect(res.body.detail).toBe('No pudimos procesar el registro. Intentá nuevamente.');
    expect((await ctx.pg.query(`SELECT 1 FROM users WHERE email = $1`, [email])).rows).toHaveLength(0);
    const a = await ctx.pg.query<{ module: string; new_values: Record<string, unknown> }>(
      `SELECT module, new_values FROM audit_log WHERE action = 'registration_blocked_bot' AND new_values->>'motivo' = 'campo_trampa' ORDER BY created_at DESC LIMIT 1`,
    );
    expect(a.rows[0]?.module).toBe('auth');
    expect(JSON.stringify(a.rows[0]?.new_values)).not.toContain(email);
  });

  it('V90 · envío instantáneo (menos de 3 s en pantalla): 422 genérico y sin cuenta', async () => {
    const email = emailNuevo();
    const res = await alta(cuerpoAlta(email, { sitio_web: '', ms_formulario: 800 }));
    expect(res.status).toBe(422);
    expect(res.body.type).toBe('urn:acalud:problema:registro-bloqueado');
    expect((await ctx.pg.query(`SELECT 1 FROM users WHERE email = $1`, [email])).rows).toHaveLength(0);
    const a = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'registration_blocked_bot' AND new_values->>'motivo' = 'demasiado_rapido'`);
    expect(a.rows.length).toBeGreaterThan(0);
  });

  it('V90 · alta normal con trampa vacía y tiempo humano: 201', async () => {
    expect((await alta(cuerpoAlta(emailNuevo(), { sitio_web: '', ms_formulario: 12000 }))).status).toBe(201);
  });

  it('RNF-02 · límite de altas por IP: pasado el tope responde 429 y no crea la cuenta', async () => {
    const previo = process.env['ACALUD_LIMITE_REGISTRO_POR_HORA'];
    process.env['ACALUD_LIMITE_REGISTRO_POR_HORA'] = '1';
    try {
      // El contador es de la ventana en curso: se consume lo que haga falta hasta ver el 429.
      let ultimo = 0;
      for (let i = 0; i < 3 && ultimo !== 429; i++) ultimo = (await alta(cuerpoAlta(emailNuevo()))).status;
      expect(ultimo).toBe(429);
      const email = emailNuevo();
      expect((await alta(cuerpoAlta(email))).status).toBe(429);
      const n = await ctx.pg.query(`SELECT count(*)::int AS n FROM users WHERE email = $1`, [email]);
      expect(n.rows[0]?.n).toBe(0);
    } finally {
      if (previo === undefined) delete process.env['ACALUD_LIMITE_REGISTRO_POR_HORA'];
      else process.env['ACALUD_LIMITE_REGISTRO_POR_HORA'] = previo;
    }
  });
});

describe('CU-01 v2 · A5/A6 verificar y reenviar el correo', () => {
  async function altaConToken(): Promise<{ email: string; token: string }> {
    const email = emailNuevo();
    const res = await alta(cuerpoAlta(email));
    return { email, token: res.body.token as string };
  }
  const ultimoEnlace = async (email: string): Promise<string> => {
    const r = await ctx.pg.query<{ body: string }>(`SELECT body FROM outbox_emails WHERE recipient = $1 AND template = 'verificacion_email' ORDER BY created_at DESC LIMIT 1`, [email]);
    const m = /[?&]token=([^"&\s]+)/.exec(r.rows[0]?.body ?? '');
    return m === null ? '' : decodeURIComponent(m[1] as string);
  };

  it('reenviar invalida el token anterior y emite uno nuevo que sí verifica; audita email_verified en el módulo auth', async () => {
    const { email, token } = await altaConToken();
    const viejo = await ultimoEnlace(email);
    expect(viejo).not.toBe('');

    const reenvio = await ctx.request.post('/api/v1/auth/verificacion/reenvio').set('Authorization', `Bearer ${token}`);
    expect(reenvio.status).toBe(200);
    expect(reenvio.body.ya_verificada).toBe(false);
    const nuevo = await ultimoEnlace(email);
    expect(nuevo).not.toBe(viejo);

    // El token viejo ya no sirve (410) y el nuevo verifica.
    expect((await ctx.request.post('/api/v1/auth/verificacion').send({ token: viejo })).status).toBe(410);
    expect((await ctx.request.post('/api/v1/auth/verificacion').send({ token: nuevo })).status).toBe(200);
    const u = await ctx.pg.query<{ email_verified: boolean }>(`SELECT email_verified FROM users WHERE email = $1`, [email]);
    expect(u.rows[0]?.email_verified).toBe(true);
    const ev = await ctx.pg.query<{ module: string }>(`SELECT module FROM audit_log WHERE action = 'email_verified' AND entity_id = (SELECT id FROM users WHERE email = $1)`, [email]);
    expect(ev.rows[0]?.module).toBe('auth');

    // Ya verificada: reenviar no manda otro correo.
    const antes = (await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE recipient = $1`, [email])).rowCount;
    const otra = await ctx.request.post('/api/v1/auth/verificacion/reenvio').set('Authorization', `Bearer ${token}`);
    expect(otra.body.ya_verificada).toBe(true);
    expect((await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE recipient = $1`, [email])).rowCount).toBe(antes);
  });

  it('reenviar exige sesión (401)', async () => {
    expect((await ctx.request.post('/api/v1/auth/verificacion/reenvio')).status).toBe(401);
  });

  it('un token vencido responde 410 y no verifica', async () => {
    const { email } = await altaConToken();
    const enlace = await ultimoEnlace(email);
    await ctx.pg.query(`UPDATE auth_tokens SET created_at = now() - interval '2 days', expires_at = now() - interval '1 minute' WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [email]);
    expect((await ctx.request.post('/api/v1/auth/verificacion').send({ token: enlace })).status).toBe(410);
    const u = await ctx.pg.query<{ email_verified: boolean }>(`SELECT email_verified FROM users WHERE email = $1`, [email]);
    expect(u.rows[0]?.email_verified).toBe(false);
  });
});

describe('CU-02 v2 · Iniciar sesión', () => {
  const desdeIp = (ip: string, email: string, contrasena: string) =>
    ctx.request.post('/api/v1/auth/sesion').set('X-Forwarded-For', ip).send({ email, contrasena });

  it('éxito: cookie HttpOnly, último acceso, auditoría user_logged_in (módulo auth) y contexto B2C', async () => {
    const email = emailNuevo();
    await registrar(email);
    await ctx.pg.query(`UPDATE users SET last_login = NULL WHERE email = $1`, [email]);

    const res = await login(` ${email.toUpperCase()} `); // se normaliza el correo
    expect(res.status).toBe(200);
    expect(res.body.cuenta.email).toBe(email);
    expect(res.body.contexto).toEqual({ es_admin: false, escuelas: [], invitaciones_pendientes: 0 });
    const cookie = (res.headers['set-cookie'] as unknown as string[] | undefined)?.find((c) => c.startsWith('acalud_sesion='));
    expect(cookie?.toLowerCase()).toContain('httponly');
    expect(cookie?.toLowerCase()).toContain('samesite=lax');

    const u = await ctx.pg.query<{ last_login: Date | null }>(`SELECT last_login FROM users WHERE email = $1`, [email]);
    expect(u.rows[0]?.last_login).not.toBeNull();
    const ev = await ctx.pg.query<{ module: string; entity_type: string }>(
      `SELECT module, entity_type FROM audit_log WHERE action = 'user_logged_in' AND entity_id = (SELECT id FROM users WHERE email = $1)`,
      [email],
    );
    expect(ev.rows).toEqual([{ module: 'auth', entity_type: 'users' }]);
  });

  it('A6 · una cuenta sin verificar entra con capacidades limitadas', async () => {
    const email = emailNuevo();
    await registrar(email);
    const res = await login(email);
    expect(res.status).toBe(200);
    expect(res.body.capacidades_limitadas).toBe(true);
  });

  it('paso 7 · el contexto trae escuelas activas con su rol e invitaciones pendientes; admin se marca', async () => {
    const email = emailNuevo();
    await registrar(email);
    const uid = (await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email])).rows[0]!.id;
    const escuela = async (nombre: string, status = 'active') =>
      (await ctx.pg.query<{ id: string }>(
        `INSERT INTO institutions (legal_name, tax_id, email, status) VALUES ($1, $2, $3, $4::institution_status) RETURNING id`,
        [nombre, String(Math.floor(Math.random() * 1e11)).padStart(11, '3'), `${randomUUID()}@escuela.edu.ar`, status],
      )).rows[0]!.id;
    const activa = await escuela('Escuela Norte');
    const otra = await escuela('Colegio Sur');
    const suspendida = await escuela('Escuela Suspendida', 'suspended');
    await ctx.pg.query(`INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at) VALUES ($1, $2, $3, 'encargado', 'active', now())`, [activa, uid, email]);
    await ctx.pg.query(`INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at) VALUES ($1, $2, $3, 'docente', 'active', now())`, [suspendida, uid, email]);
    await ctx.pg.query(`INSERT INTO institution_members (institution_id, user_id, invited_email, role, status) VALUES ($1, $2, $3, 'docente', 'invited')`, [otra, uid, email]);

    const res = await login(email);
    expect(res.body.contexto).toEqual({
      es_admin: false,
      escuelas: [{ id: activa, nombre: 'Escuela Norte', rol: 'encargado' }],
      invitaciones_pendientes: 1,
    });
    const viaMe = await ctx.request.get('/api/v1/me/contexto').set('Authorization', `Bearer ${res.body.token}`);
    expect(viaMe.body).toEqual(res.body.contexto);
    expect((await ctx.request.get('/api/v1/me/contexto')).status).toBe(401);

    await ctx.pg.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [uid]);
    expect((await login(email)).body.contexto.es_admin).toBe(true);
  });

  it('A2 / RN-02.1 · correo inexistente y contraseña incorrecta responden lo mismo; solo la cuenta existente queda auditada', async () => {
    const email = emailNuevo();
    await registrar(email);
    const mala = await login(email, 'Otra-clave-incorrecta1');
    const fantasma = await login(emailNuevo(), 'Otra-clave-incorrecta1');
    for (const r of [mala, fantasma]) {
      expect(r.status).toBe(401);
      expect(r.body.type).toBe('urn:acalud:problema:credenciales-invalidas');
      expect(r.body.detail).toBe('El correo electrónico o la contraseña son incorrectos.');
      expect(r.headers['set-cookie']).toBeUndefined();
    }
    const ev = await ctx.pg.query<{ new_values: { motivo: string } }>(
      `SELECT new_values FROM audit_log WHERE action = 'login_failed' AND entity_id = (SELECT id FROM users WHERE email = $1)`,
      [email],
    );
    expect(ev.rows.map((r) => r.new_values.motivo)).toEqual(['credenciales']);
    expect(JSON.stringify(ev.rows)).not.toContain('Otra-clave-incorrecta1'); // nunca la contraseña
  });

  it('A3 · 5 fallos por correo bloquean 15 min (incluso con la contraseña correcta) y avisan al titular una vez', async () => {
    const email = emailNuevo();
    await registrar(email);
    for (let i = 0; i < 4; i++) expect((await login(email, 'Otra-clave-incorrecta1')).status).toBe(401);
    const quinto = await login(email, 'Otra-clave-incorrecta1');
    expect(quinto.status).toBe(423);
    expect(quinto.body.detail).toBe('Superaste el máximo de intentos fallidos. Esperá unos minutos o restablecé tu contraseña.');
    expect((await login(email, CONTRASENA_OK)).status).toBe(423);

    const fallos = await ctx.pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM login_attempts WHERE email = $1 AND result = 'failed'`, [email]);
    expect(fallos.rows[0]?.n).toBe(5);
    const aviso = await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE recipient = $1 AND template = 'aviso-bloqueo'`, [email]);
    expect(aviso.rows).toHaveLength(1);

    // Pasada la ventana, vuelve a entrar.
    await ctx.pg.query(`UPDATE login_attempts SET attempted_at = now() - interval '16 minutes' WHERE email = $1`, [email]);
    expect((await login(email, CONTRASENA_OK)).status).toBe(200);
  });

  it('A3 · 30 fallos desde una misma IP la bloquean para cualquier correo; otra IP sigue entrando', async () => {
    const ip = '203.0.113.77';
    for (let i = 0; i < 30; i++) await desdeIp(ip, emailNuevo(), 'Otra-clave-incorrecta1');
    const email = emailNuevo();
    await registrar(email);
    expect((await desdeIp(ip, email, CONTRASENA_OK)).status).toBe(423);
    expect((await desdeIp('203.0.113.78', email, CONTRASENA_OK)).status).toBe(200);
  });

  it('A4 · cuenta desactivada: con la contraseña correcta informa la desactivación; con otra, el mensaje genérico', async () => {
    const email = emailNuevo();
    const alta = await registrar(email);
    await ctx.pg.query(`UPDATE users SET is_active = false WHERE email = $1`, [email]);

    expect((await login(email, 'Otra-clave-incorrecta1')).status).toBe(401); // no revela nada sin la contraseña
    const res = await login(email);
    expect(res.status).toBe(403);
    expect(res.body.type).toBe('urn:acalud:problema:cuenta-desactivada');
    expect(res.body.detail).toBe('Tu cuenta se encuentra desactivada. Contactá al soporte de Acalud para más información.');
    expect(res.headers['set-cookie']).toBeUndefined();
    const ev = await ctx.pg.query<{ new_values: { motivo: string } }>(
      `SELECT new_values FROM audit_log WHERE action = 'login_failed' AND entity_id = (SELECT id FROM users WHERE email = $1) ORDER BY created_at`,
      [email],
    );
    expect(ev.rows.map((r) => r.new_values.motivo)).toEqual(['credenciales', 'cuenta_desactivada']);

    // La sesión que se abrió al registrarse deja de servir (V70).
    expect((await ctx.request.get('/api/v1/me').set('Authorization', `Bearer ${alta.body.token}`)).status).toBe(401);
  });

  it('RN-02.4 · una cuenta admin no absorbe el carrito del navegador', async () => {
    const email = emailNuevo();
    await registrar(email);
    await ctx.pg.query(`UPDATE users SET role = 'admin' WHERE email = $1`, [email]);
    const token = (await login(email)).body.token as string;
    const prod = await ctx.pg.query<{ id: string }>(`SELECT id FROM products WHERE is_active AND stock > 0 LIMIT 1`);
    const lineas = prod.rows[0] ? [{ producto_id: prod.rows[0].id, cantidad: 1 }] : [];
    const r = await ctx.request.post('/api/v1/carrito/fusionar').set('Authorization', `Bearer ${token}`).send({ lineas });
    expect(r.status).toBe(200);
    expect(r.body.lineas).toEqual([]);
    expect(r.body.ajustes).toEqual([]);
    const carts = await ctx.pg.query(`SELECT 1 FROM carts WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [email]);
    expect(carts.rows).toHaveLength(0);
  });
});

describe('CU-02 v2.5 · A8 ingreso desde la APK (V96)', () => {
  const MENSAJE_A8 =
    'La aplicación móvil es exclusiva para Ludotecas Escolares. Ingresá desde el navegador web para acceder a la tienda o al Backoffice';
  const loginApk = (email: string, contrasena = CONTRASENA_OK) =>
    ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena, cliente: 'apk' });

  async function cuentaCon(membresia: { rol: 'encargado' | 'docente'; status: 'active' | 'invited' } | null) {
    const email = emailNuevo();
    await registrar(email);
    const uid = (await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email])).rows[0]!.id;
    if (membresia !== null) {
      const inst = (await ctx.pg.query<{ id: string }>(
        `INSERT INTO institutions (legal_name, tax_id, email, status) VALUES ('Escuela APK', $1, $2, 'active') RETURNING id`,
        [String(Math.floor(Math.random() * 1e11)).padStart(11, '3'), `${randomUUID()}@escuela.edu.ar`],
      )).rows[0]!.id;
      await ctx.pg.query(
        `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [inst, uid, email, membresia.rol, membresia.status, membresia.status === 'active' ? new Date() : null],
      );
    }
    return { email, uid };
  }
  const sesionesDe = async (uid: string) =>
    (await ctx.pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM sessions WHERE user_id = $1`, [uid])).rows[0]!.n;

  it('cuenta solo B2C: 403 apk-solo-ludotecas con el texto del CU, sin sesión nueva ni cookie, y queda auditado', async () => {
    const { email, uid } = await cuentaCon(null);
    const antes = await sesionesDe(uid);
    const res = await loginApk(email);
    expect(res.status).toBe(403);
    expect(res.body.type).toBe('urn:acalud:problema:apk-solo-ludotecas');
    expect(res.body.detail).toBe(MENSAJE_A8);
    expect(res.body.token).toBeUndefined();
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(await sesionesDe(uid)).toBe(antes);
    const ev = await ctx.pg.query<{ new_values: { motivo: string } }>(
      `SELECT new_values FROM audit_log WHERE action = 'login_failed' AND entity_id = $1`,
      [uid],
    );
    expect(ev.rows.map((r) => r.new_values.motivo)).toEqual(['apk_sin_membresia']);
    // No cuenta como intento fallido: las credenciales eran correctas.
    const fallos = await ctx.pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM login_attempts WHERE email = $1 AND result = 'failed'`, [email]);
    expect(fallos.rows[0]?.n).toBe(0);
  });

  it('admin global: 403 aunque tenga una membresía escolar', async () => {
    const { email, uid } = await cuentaCon({ rol: 'encargado', status: 'active' });
    await ctx.pg.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [uid]);
    const res = await loginApk(email);
    expect(res.status).toBe(403);
    expect(res.body.type).toBe('urn:acalud:problema:apk-solo-ludotecas');
  });

  it('encargado activo: 200 con token Bearer que sirve y sin cookie', async () => {
    const { email } = await cuentaCon({ rol: 'encargado', status: 'active' });
    const res = await loginApk(email);
    expect(res.status).toBe(200);
    expect(res.body.contexto.escuelas).toHaveLength(1);
    expect(res.headers['set-cookie']).toBeUndefined();
    const me = await ctx.request.get('/api/v1/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.status).toBe(200);
  });

  it('docente solo invitado: 200 (puede aceptar la invitación desde la APK, CU-21 A3)', async () => {
    const { email } = await cuentaCon({ rol: 'docente', status: 'invited' });
    const res = await loginApk(email);
    expect(res.status).toBe(200);
    expect(res.body.contexto).toMatchObject({ escuelas: [], invitaciones_pendientes: 1 });
  });

  it('la web no cambia: sin `cliente` o con `web` una cuenta B2C entra con cookie', async () => {
    const { email } = await cuentaCon(null);
    for (const cuerpo of [{ email, contrasena: CONTRASENA_OK }, { email, contrasena: CONTRASENA_OK, cliente: 'web' }]) {
      const res = await ctx.request.post('/api/v1/auth/sesion').send(cuerpo);
      expect(res.status).toBe(200);
      const cookie = (res.headers['set-cookie'] as unknown as string[] | undefined)?.find((c) => c.startsWith('acalud_sesion='));
      expect(cookie).toBeDefined();
    }
  });

  it('contraseña incorrecta desde la APK: 401 genérico, sin revelar si hay membresía; `cliente` inválido: 422', async () => {
    const { email } = await cuentaCon(null);
    const res = await loginApk(email, 'Otra-clave-incorrecta1');
    expect(res.status).toBe(401);
    expect(res.body.type).toBe('urn:acalud:problema:credenciales-invalidas');
    const raro = await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: CONTRASENA_OK, cliente: 'ios' });
    expect(raro.status).toBe(422);
  });
});

describe('CU-16 · Registrar institución', () => {
  it('@scenario:AUT-CU023-HAPPY-001 · registra la institución y crea la membresía de encargado', async () => {
    const email = emailNuevo();
    await registrar(email);
    // CU-01 RN-01.4 (v2): registrar una institución exige la cuenta verificada.
    await ctx.pg.query(`UPDATE users SET email_verified = true WHERE email = $1`, [email]);
    const token = (await login(email)).body.token as string;

    const res = await ctx.request
      .post('/api/v1/instituciones')
      .set('Authorization', `Bearer ${token}`)
      .send({
        nombre_legal: 'Escuela San Martín',
        identificador_tributario: '30-71234567-1',
        tipo_gestion: 'privada',
        niveles: ['Primaria', 'Secundaria'],
        email_institucional: 'institucional@sanmartin.edu.ar',
        domicilio: {
          calle: 'Av. Siempre Viva',
          numero: '123',
          localidad: 'La Plata',
          provincia: 'Buenos Aires',
          codigo_postal: '1900',
        },
      });

    expect(res.status).toBe(201);

    const institution = await ctx.pg.query<{ id: string; legal_name: string; tax_id: string; email: string }>(
      `SELECT id, legal_name, tax_id, email FROM institutions WHERE lower(email) = lower($1)`,
      ['institucional@sanmartin.edu.ar'],
    );
    expect(institution.rows[0]?.legal_name).toBe('Escuela San Martín');
    // RN-001: el CUIT se persiste normalizado a dígitos, sin guiones.
    expect(institution.rows[0]?.tax_id).toBe('30712345671');

    const membership = await ctx.pg.query<{ is_admin: boolean }>(
      `SELECT (it.role = 'encargado') AS is_admin FROM institution_members it
         JOIN users u ON u.id = it.user_id
        WHERE lower(u.email) = lower($1)`,
      [email],
    );
    expect(membership.rows[0]?.is_admin).toBe(true);
  });
});

describe('CU-03 v2 · Cerrar sesión', () => {
  const cerrar = (token: string) => ctx.request.delete('/api/v1/auth/sesion').set('Cookie', `acalud_sesion=${token}`);

  it('revoca en el servidor, audita user_logged_out (módulo auth) y expira la cookie con sus atributos', async () => {
    const email = emailNuevo();
    await registrar(email);
    const token = (await login(email)).body.token as string;

    const r = await cerrar(token);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ya_cerrada: false });
    const cookie = (r.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('acalud_sesion='))!;
    expect(cookie).toMatch(/^acalud_sesion=;/);
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(cookie.toLowerCase()).toContain('httponly');
    expect(cookie.toLowerCase()).toContain('samesite=lax');
    expect(cookie).toContain('Path=/');

    // RN-03.3: el token interceptado ya no sirve, ni como cookie ni como Bearer.
    expect((await ctx.request.get('/api/v1/me').set('Cookie', `acalud_sesion=${token}`)).status).toBe(401);
    expect((await ctx.request.get('/api/v1/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
    // Queda solo la sesión que abrió el registro (CU-01): la del login ya no existe.
    const sesiones = await ctx.pg.query(`SELECT 1 FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [email]);
    expect(sesiones.rows).toHaveLength(1);

    const ev = await ctx.pg.query<{ module: string; entity_type: string; actor_user_id: string; entity_id: string }>(
      `SELECT module, entity_type, actor_user_id, entity_id FROM audit_log
        WHERE action = 'user_logged_out' AND entity_id = (SELECT id FROM users WHERE email = $1)`,
      [email],
    );
    expect(ev.rows).toHaveLength(1);
    expect(ev.rows[0]).toMatchObject({ module: 'auth', entity_type: 'users' });
    expect(ev.rows[0]?.actor_user_id).toBe(ev.rows[0]?.entity_id);
  });

  it('A2 · idempotente: repetir el cierre, o cerrar sin sesión, responde 200 con ya_cerrada y no audita de nuevo', async () => {
    const email = emailNuevo();
    await registrar(email);
    const token = (await login(email)).body.token as string;
    expect((await cerrar(token)).body).toEqual({ ya_cerrada: false });

    const segunda = await cerrar(token);
    expect(segunda.status).toBe(200);
    expect(segunda.body).toEqual({ ya_cerrada: true });
    const sinCredenciales = await ctx.request.delete('/api/v1/auth/sesion');
    expect(sinCredenciales.status).toBe(200);
    expect(sinCredenciales.body).toEqual({ ya_cerrada: true });
    expect(sinCredenciales.headers['set-cookie']).toBeDefined();

    const n = await ctx.pg.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit_log WHERE action = 'user_logged_out' AND entity_id = (SELECT id FROM users WHERE email = $1)`,
      [email],
    );
    expect(n.rows[0]?.n).toBe('1');
  });

  it('A2 · una sesión ya vencida se cierra igual (el cliente la informa como "ya cerrada")', async () => {
    const email = emailNuevo();
    await registrar(email);
    const token = (await login(email)).body.token as string;
    await ctx.pg.query(`UPDATE sessions SET created_at = now() - interval '2 days', expires_at = now() - interval '1 minute' WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [email]);
    const r = await cerrar(token);
    expect(r.status).toBe(200);
    expect(r.headers['set-cookie']).toBeDefined();
  });

  it('cerrar una sesión no cierra las otras sesiones de la cuenta', async () => {
    const email = emailNuevo();
    await registrar(email);
    const a = (await login(email)).body.token as string;
    const b = (await login(email)).body.token as string;
    await cerrar(a);
    expect((await ctx.request.get('/api/v1/me').set('Authorization', `Bearer ${b}`)).status).toBe(200);
  });

  it('RN-03.2 · el carrito de la cuenta sigue en la base y vuelve al iniciar sesión de nuevo', async () => {
    const email = emailNuevo();
    await registrar(email);
    const token = (await login(email)).body.token as string;
    const prod = await ctx.pg.query<{ id: string }>(`SELECT id FROM products WHERE is_active AND stock > 0 LIMIT 1`);
    const producto = prod.rows[0];
    if (!producto) return; // sin catálogo sembrado no hay qué guardar
    const lleno = await ctx.request
      .post('/api/v1/carrito/fusionar')
      .set('Authorization', `Bearer ${token}`)
      .send({ lineas: [{ producto_id: producto.id, cantidad: 1 }] });
    expect(lleno.body.lineas).toHaveLength(1);

    await cerrar(token);
    const filas = await ctx.pg.query(
      `SELECT 1 FROM cart_items WHERE cart_id = (SELECT id FROM carts WHERE user_id = (SELECT id FROM users WHERE email = $1))`,
      [email],
    );
    expect(filas.rows).toHaveLength(1);

    const otra = (await login(email)).body.token as string;
    const vuelta = await ctx.request.post('/api/v1/carrito/fusionar').set('Authorization', `Bearer ${otra}`).send({ lineas: [] });
    expect(vuelta.body.lineas).toHaveLength(1);
  });

  it('RNF-02 · las respuestas a pedidos con credenciales no se guardan en caché; las anónimas no se tocan', async () => {
    const email = emailNuevo();
    await registrar(email);
    const token = (await login(email)).body.token as string;
    const privada = await ctx.request.get('/api/v1/me').set('Cookie', `acalud_sesion=${token}`);
    expect(privada.headers['cache-control']).toBe('no-store');
    expect(privada.headers['vary']).toMatch(/Cookie/i);
    const anonima = await ctx.request.get('/api/v1/me');
    expect(anonima.headers['cache-control']).toBeUndefined();
  });
});

describe('Sesión dual (ADR-004) · cookie y Bearer sobre el mismo store', () => {
  it('GET /me funciona con Bearer y con cookie; el logout revoca en ambos canales', async () => {
    const email = emailNuevo();
    await registrar(email);
    const token = (await login(email)).body.token as string;

    // Bearer (APK)
    const conBearer = await ctx.request
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${token}`);
    expect(conBearer.status).toBe(200);
    expect(conBearer.body.email).toBe(email);

    // Cookie (web)
    const conCookie = await ctx.request
      .get('/api/v1/me')
      .set('Cookie', `acalud_sesion=${token}`);
    expect(conCookie.status).toBe(200);

    // Logout invalida server-side.
    const logout = await ctx.request
      .delete('/api/v1/auth/sesion')
      .set('Authorization', `Bearer ${token}`);
    expect(logout.status).toBe(200);
    expect(logout.body).toEqual({ ya_cerrada: false });

    // La revocación afecta a ambos canales.
    expect((await ctx.request.get('/api/v1/me').set('Authorization', `Bearer ${token}`)).status).toBe(
      401,
    );
    expect((await ctx.request.get('/api/v1/me').set('Cookie', `acalud_sesion=${token}`)).status).toBe(
      401,
    );
  });

  it('GET /me sin credenciales responde 401 con Problem Details', async () => {
    const res = await ctx.request.get('/api/v1/me');
    expect(res.status).toBe(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(typeof res.body.trace_id).toBe('string');
  });
});
