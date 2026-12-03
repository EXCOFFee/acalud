import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-21 (v2) · Gestionar Plantel Docente Institucional, contra la app real + PostgreSQL real.
const PW = 'correcta-bateria-caballo-grapa';

let ctx: CtxApp;

beforeAll(async () => {
  ctx = await levantarApp();
});

afterAll(async () => {
  await ctx?.detener();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function cuenta(nombre = 'Ana', apellido = 'Gómez'): Promise<{ token: string; email: string; id: string }> {
  const email = `${randomUUID()}@escuela.edu.ar`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, nombre, apellido });
  await ctx.pg.query(`UPDATE users SET email_verified = true WHERE email = $1`, [email]);
  const login = await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW });
  const r = await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email]);
  return { token: login.body.token as string, email, id: r.rows[0]!.id };
}

/** Escuela nueva cuyo encargado es una cuenta nueva. */
async function escuela(nombreLegal = 'Escuela Normal N°1'): Promise<{ id: string; encargado: Awaited<ReturnType<typeof cuenta>> }> {
  const encargado = await cuenta('Elena', 'Encargada');
  const res = await ctx.request
    .post('/api/v1/instituciones')
    .set(bearer(encargado.token))
    .send(cuerpoInstitucion({ nombre_legal: nombreLegal }));
  expect(res.status).toBe(201);
  return { id: res.body.institucion_id as string, encargado };
}

const invitar = (token: string, institucionId: string, body: Record<string, unknown>) =>
  ctx.request.post(`/api/v1/instituciones/${institucionId}/plantel/invitaciones`).set(bearer(token)).send(body);

const listar = (token: string, institucionId: string, query = '') =>
  ctx.request.get(`/api/v1/instituciones/${institucionId}/plantel${query}`).set(bearer(token));

async function agregarMiembro(institucionId: string, usuarioId: string, rol: string, estado: string): Promise<string> {
  const r = await ctx.pg.query<{ id: string }>(
    `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at)
     VALUES ($1, $2, (SELECT email FROM users WHERE id = $2), $3, $4::varchar, CASE WHEN $4::varchar = 'active' THEN now() END)
     RETURNING id`,
    [institucionId, usuarioId, rol, estado],
  );
  return r.rows[0]!.id;
}

describe('CU-21 · ver plantel (paso 3) y permisos (A1)', () => {
  it('el encargado ve la grilla: él mismo como encargado activo', async () => {
    const { id, encargado } = await escuela();
    const res = await listar(encargado.token, id);
    expect(res.status).toBe(200);
    expect(res.body.miembros).toHaveLength(1);
    expect(res.body.miembros[0]).toMatchObject({
      email: encargado.email,
      nombre: 'Elena Encargada',
      rol: 'encargado',
      estado: 'active',
      tiene_cuenta: true,
    });
  });

  it('filtra por estado y busca por nombre o correo', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta('Pedro', 'Pizarro');
    await agregarMiembro(id, docente.id, 'docente', 'invited');

    const invitados = await listar(encargado.token, id, '?estado=invited');
    expect(invitados.body.miembros.map((m: { email: string }) => m.email)).toEqual([docente.email]);
    const porNombre = await listar(encargado.token, id, '?q=pizar');
    expect(porNombre.body.miembros).toHaveLength(1);
    // La búsqueda es literal: "%" no actúa como comodín.
    const comodin = await listar(encargado.token, id, '?q=%25');
    expect(comodin.body.miembros).toHaveLength(0);
  });

  it('A1: un docente de la escuela recibe 403 con el mensaje del CU; un ajeno, 404', async () => {
    const { id } = await escuela();
    const docente = await cuenta();
    await agregarMiembro(id, docente.id, 'docente', 'active');
    const res = await listar(docente.token, id);
    expect(res.status).toBe(403);
    expect(res.body.detail).toBe('Solo el Encargado Institucional está habilitado para gestionar el plantel docente.');

    const ajeno = await cuenta();
    expect((await listar(ajeno.token, id)).status).toBe(404);
    expect((await listar(ajeno.token, randomUUID())).status).toBe(404);
    expect((await listar(ajeno.token, 'no-es-uuid')).status).toBe(404);
  });

  it('A1: un encargado revocado tampoco gestiona el plantel', async () => {
    const { id } = await escuela();
    const exEncargado = await cuenta();
    await agregarMiembro(id, exEncargado.id, 'encargado', 'revoked');
    expect((await listar(exEncargado.token, id)).status).toBe(403);
  });

  it('sin sesión → 401', async () => {
    const { id } = await escuela();
    expect((await ctx.request.get(`/api/v1/instituciones/${id}/plantel`)).status).toBe(401);
  });
});

describe('CU-21 · invitar (pasos 4–11, A2, A4)', () => {
  it('cuenta existente: membresía invitada, correo, alerta interna y auditoría b2b', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta();
    const res = await invitar(encargado.token, id, { email: docente.email.toUpperCase() });
    expect(res.status).toBe(201);
    expect(res.body.miembro).toMatchObject({ email: docente.email, rol: 'docente', estado: 'invited', tiene_cuenta: true });
    expect(res.body.miembro.ingreso_en).toBeNull();
    const miembroId = res.body.miembro.miembro_id as string;

    const correo = await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'invitacion_plantel' AND recipient = $1`, [
      docente.email,
    ]);
    expect(correo.rows).toHaveLength(1);
    const alerta = await ctx.pg.query(
      `SELECT 1 FROM notifications WHERE recipient_user_id = $1 AND type = 'invitacion_plantel'`,
      [docente.id],
    );
    expect(alerta.rows).toHaveLength(1);
    const evento = await ctx.pg.query<{ module: string; actor_user_id: string }>(
      `SELECT module, actor_user_id FROM audit_log WHERE action = 'member_invited' AND entity_id = $1`,
      [miembroId],
    );
    expect(evento.rows).toEqual([{ module: 'b2b', actor_user_id: encargado.id }]);
  });

  it('puede invitar a un co-encargado (rol encargado)', async () => {
    const { id, encargado } = await escuela();
    const otro = await cuenta();
    const res = await invitar(encargado.token, id, { email: otro.email, rol: 'encargado' });
    expect(res.status).toBe(201);
    expect(res.body.miembro.rol).toBe('encargado');
  });

  it('A2: correo sin cuenta → 409 que pide confirmar; confirmado, queda la invitación al correo (V8)', async () => {
    const { id, encargado } = await escuela();
    const email = `${randomUUID()}@sin-cuenta.edu.ar`;
    const sinConfirmar = await invitar(encargado.token, id, { email });
    expect(sinConfirmar.status).toBe(409);
    expect(sinConfirmar.body.type).toBe('urn:acalud:problema:correo-sin-cuenta');
    expect(sinConfirmar.body.detail).toBe(
      'No encontramos una cuenta registrada con ese correo. ¿Deseás enviarle una invitación para que cree su cuenta en Acalud?',
    );

    const confirmado = await invitar(encargado.token, id, { email, invitar_sin_cuenta: true });
    expect(confirmado.status).toBe(201);
    expect(confirmado.body.miembro).toMatchObject({ email, estado: 'invited', tiene_cuenta: false, nombre: null });
    const correo = await ctx.pg.query(
      `SELECT 1 FROM outbox_emails WHERE template = 'invitacion_plantel_sin_cuenta' AND recipient = $1`,
      [email],
    );
    expect(correo.rows).toHaveLength(1);

    // Volver a invitar al mismo correo: ya hay una invitación pendiente (A4).
    const otraVez = await invitar(encargado.token, id, { email, invitar_sin_cuenta: true });
    expect(otraVez.status).toBe(409);
    expect(otraVez.body.type).toBe('urn:acalud:problema:invitacion-pendiente');
  });

  it('A4: invitado → ofrece reenviar; activo → informa; revocado → ofrece rehabilitar', async () => {
    const { id, encargado } = await escuela();
    const invitado = await cuenta();
    const activo = await cuenta();
    const revocado = await cuenta();
    await agregarMiembro(id, invitado.id, 'docente', 'invited');
    await agregarMiembro(id, activo.id, 'docente', 'active');
    await agregarMiembro(id, revocado.id, 'docente', 'revoked');

    const r1 = await invitar(encargado.token, id, { email: invitado.email });
    expect(r1.status).toBe(409);
    expect(r1.body.type).toBe('urn:acalud:problema:invitacion-pendiente');

    const r2 = await invitar(encargado.token, id, { email: activo.email });
    expect(r2.status).toBe(409);
    expect(r2.body.type).toBe('about:blank');
    expect(r2.body.detail).toMatch(/Activo/);

    const r3 = await invitar(encargado.token, id, { email: revocado.email });
    expect(r3.status).toBe(409);
    expect(r3.body.type).toBe('urn:acalud:problema:miembro-revocado');
    expect(r3.body.detail).toBe('Este docente ya perteneció a la institución y figura revocado.');
  });

  it('RN-21.1: la misma persona puede estar en otra escuela al mismo tiempo', async () => {
    const a = await escuela();
    const b = await escuela();
    const docente = await cuenta();
    expect((await invitar(a.encargado.token, a.id, { email: docente.email })).status).toBe(201);
    expect((await invitar(b.encargado.token, b.id, { email: docente.email })).status).toBe(201);
  });

  it('A8: correo inválido o rol inexistente → 422; un docente no puede invitar (403)', async () => {
    const { id, encargado } = await escuela();
    expect((await invitar(encargado.token, id, { email: 'no-es-correo' })).status).toBe(422);
    expect((await invitar(encargado.token, id, { email: 'x@y.com', rol: 'admin' })).status).toBe(422);
    const docente = await cuenta();
    await agregarMiembro(id, docente.id, 'docente', 'active');
    expect((await invitar(docente.token, id, { email: `${randomUUID()}@x.com` })).status).toBe(403);
  });

  it('el nombre de la escuela se escapa en el HTML del correo (sin inyección)', async () => {
    const { id, encargado } = await escuela('Escuela <b>"Malvada"</b>');
    const docente = await cuenta();
    expect((await invitar(encargado.token, id, { email: docente.email })).status).toBe(201);
    const r = await ctx.pg.query<{ body: string }>(
      `SELECT body FROM outbox_emails WHERE template = 'invitacion_plantel' AND recipient = $1`,
      [docente.email],
    );
    expect(r.rows[0]!.body).toContain('Escuela &lt;b&gt;&quot;Malvada&quot;&lt;/b&gt;');
    expect(r.rows[0]!.body).not.toContain('<b>"Malvada"</b>');
  });
});

describe('CU-21 · reenviar invitación (A4)', () => {
  it('reenvía una invitación pendiente; no una activa; no la de otra escuela', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta();
    const alta = await invitar(encargado.token, id, { email: docente.email });
    const miembroId = alta.body.miembro.miembro_id as string;

    const reenvio = await ctx.request
      .post(`/api/v1/instituciones/${id}/plantel/${miembroId}/reenvio`)
      .set(bearer(encargado.token));
    expect(reenvio.status).toBe(200);
    const correos = await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'invitacion_plantel' AND recipient = $1`, [
      docente.email,
    ]);
    expect(correos.rows).toHaveLength(2);

    const activo = await cuenta();
    const activoId = await agregarMiembro(id, activo.id, 'docente', 'active');
    expect(
      (await ctx.request.post(`/api/v1/instituciones/${id}/plantel/${activoId}/reenvio`).set(bearer(encargado.token))).status,
    ).toBe(409);

    const otra = await escuela();
    expect(
      (await ctx.request.post(`/api/v1/instituciones/${otra.id}/plantel/${miembroId}/reenvio`).set(bearer(otra.encargado.token)))
        .status,
    ).toBe(404);
  });
});
