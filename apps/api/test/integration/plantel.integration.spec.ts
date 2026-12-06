import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-21 (v2) · Gestionar Plantel Docente Institucional, contra la app real + PostgreSQL real.
const PW = 'Correcta-bateria-caballo-grapa9';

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
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: `${nombre} ${apellido}`, acepta_terminos: true });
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

const accion = (token: string, institucionId: string, miembroId: string, ruta: string, body?: Record<string, unknown>) =>
  ctx.request.post(`/api/v1/instituciones/${institucionId}/plantel/${miembroId}/${ruta}`).set(bearer(token)).send(body ?? {});

const cambiarRol = (token: string, institucionId: string, miembroId: string, rol: string) =>
  ctx.request.patch(`/api/v1/instituciones/${institucionId}/plantel/${miembroId}`).set(bearer(token)).send({ rol });

async function miembroDe(institucionId: string, usuarioId: string): Promise<string> {
  const r = await ctx.pg.query<{ id: string }>(
    `SELECT id FROM institution_members WHERE institution_id = $1 AND user_id = $2`,
    [institucionId, usuarioId],
  );
  return r.rows[0]!.id;
}

/** Préstamo físico abierto del miembro (cotización → suscripción activa → ejemplar → préstamo). */
async function prestamoAbierto(institucionId: string, encargadoMiembroId: string, docenteMiembroId: string): Promise<string> {
  const cot = await ctx.pg.query<{ id: string }>(
    `INSERT INTO b2b_quotes (institution_id, requested_by_member_id, billing_cycle) VALUES ($1, $2, 'monthly') RETURNING id`,
    [institucionId, encargadoMiembroId],
  );
  const sus = await ctx.pg.query<{ id: string }>(
    `INSERT INTO subscriptions (institution_id, quote_id, billing_cycle, agreed_price, status)
     VALUES ($1, $2, 'monthly', 1, 'active') RETURNING id`,
    [institucionId, cot.rows[0]!.id],
  );
  const juego = await ctx.pg.query<{ id: string }>(
    `INSERT INTO products (name, price, weight_grams, stock, is_active) VALUES ('Caja', 1, 500, 0, true) RETURNING id`,
  );
  const copia = await ctx.pg.query<{ id: string }>(
    `INSERT INTO physical_copies (product_id, asset_code, current_subscription_id, location_status)
     VALUES ($1, 'ACA-' || gen_random_uuid(), $2, 'assigned_to_school') RETURNING id`,
    [juego.rows[0]!.id, sus.rows[0]!.id],
  );
  const prestamo = await ctx.pg.query<{ id: string }>(
    `INSERT INTO physical_loans (subscription_id, physical_copy_id, teacher_member_id, handled_by_member_id, course_group)
     VALUES ($1, $2, $3, $4, '4° A') RETURNING id`,
    [sus.rows[0]!.id, copia.rows[0]!.id, docenteMiembroId, encargadoMiembroId],
  );
  return prestamo.rows[0]!.id;
}

describe('CU-21 · revocar acceso (A5)', () => {
  it('revoca a un docente activo: queda revocado (lógico) y se audita', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta();
    const mId = await agregarMiembro(id, docente.id, 'docente', 'active');
    const res = await accion(encargado.token, id, mId, 'revocacion');
    expect(res.status).toBe(200);
    expect(res.body.miembro.estado).toBe('revoked');
    // RN-21.4: la fila sigue existiendo.
    const fila = await ctx.pg.query<{ status: string; revoked_at: Date | null }>(
      `SELECT status, revoked_at FROM institution_members WHERE id = $1`,
      [mId],
    );
    expect(fila.rows[0]!.status).toBe('revoked');
    expect(fila.rows[0]!.revoked_at).not.toBeNull();
    const evento = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'member_revoked' AND entity_id = $1 AND module = 'b2b'`, [mId]);
    expect(evento.rows).toHaveLength(1);
    // Volver a revocar no aplica.
    expect((await accion(encargado.token, id, mId, 'revocacion')).status).toBe(409);
  });

  it('también revoca una invitación pendiente', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta();
    const mId = await agregarMiembro(id, docente.id, 'docente', 'invited');
    expect((await accion(encargado.token, id, mId, 'revocacion')).status).toBe(200);
  });

  it('RN-21.2: con ejemplares en préstamo sin devolver → 409 con la cantidad; devuelto, se puede', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta();
    const mId = await agregarMiembro(id, docente.id, 'docente', 'active');
    const prestamo = await prestamoAbierto(id, await miembroDe(id, encargado.id), mId);

    const bloqueado = await accion(encargado.token, id, mId, 'revocacion');
    expect(bloqueado.status).toBe(409);
    expect(bloqueado.body.detail).toBe(
      'No se puede revocar a este docente porque tiene 1 ejemplar(es) en préstamo sin devolver. Registrá primero las devoluciones.',
    );

    await ctx.pg.query(`UPDATE physical_loans SET returned_at = now(), return_condition = 'intact' WHERE id = $1`, [prestamo]);
    expect((await accion(encargado.token, id, mId, 'revocacion')).status).toBe(200);
  });

  it('RN-21.3: el único encargado activo no puede revocarse; con otro encargado, sí', async () => {
    const { id, encargado } = await escuela();
    const propio = await miembroDe(id, encargado.id);
    const solo = await accion(encargado.token, id, propio, 'revocacion');
    expect(solo.status).toBe(409);
    expect(solo.body.detail).toBe('La institución debe conservar al menos un Encargado activo. Primero designá otro Encargado.');

    const otro = await cuenta();
    await agregarMiembro(id, otro.id, 'encargado', 'active');
    expect((await accion(encargado.token, id, propio, 'revocacion')).status).toBe(200);
    // Revocado, pierde el acceso al plantel de inmediato.
    expect((await listar(encargado.token, id)).status).toBe(403);
  });
});

describe('CU-21 · cambiar rol (A6)', () => {
  it('docente → encargado, con aviso al miembro y auditoría', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta();
    const mId = await agregarMiembro(id, docente.id, 'docente', 'active');
    const res = await cambiarRol(encargado.token, id, mId, 'encargado');
    expect(res.status).toBe(200);
    expect(res.body.miembro.rol).toBe('encargado');
    const aviso = await ctx.pg.query(`SELECT 1 FROM notifications WHERE recipient_user_id = $1 AND type = 'rol_plantel_actualizado'`, [
      docente.id,
    ]);
    expect(aviso.rows).toHaveLength(1);
    const evento = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'member_role_updated' AND entity_id = $1`, [mId]);
    expect(evento.rows).toHaveLength(1);
    // El nuevo encargado ya gestiona el plantel.
    expect((await listar(docente.token, id)).status).toBe(200);
  });

  it('RN-21.3: no se degrada al único encargado; solo miembros activos; rol inválido → 422', async () => {
    const { id, encargado } = await escuela();
    const propio = await miembroDe(id, encargado.id);
    expect((await cambiarRol(encargado.token, id, propio, 'docente')).status).toBe(409);

    const invitado = await cuenta();
    const invId = await agregarMiembro(id, invitado.id, 'docente', 'invited');
    expect((await cambiarRol(encargado.token, id, invId, 'encargado')).status).toBe(409);
    expect((await cambiarRol(encargado.token, id, invId, 'admin')).status).toBe(422);
  });

  it('concurrencia: dos encargados que se degradan mutuamente a la vez → uno solo lo logra (sin deadlock)', async () => {
    const { id, encargado } = await escuela();
    const otro = await cuenta();
    const otroId = await agregarMiembro(id, otro.id, 'encargado', 'active');
    const propio = await miembroDe(id, encargado.id);

    const [a, b] = await Promise.all([
      cambiarRol(encargado.token, id, otroId, 'docente'),
      cambiarRol(otro.token, id, propio, 'docente'),
    ]);
    const exitos = [a, b].filter((r) => r.status === 200).length;
    expect(exitos).toBe(1);
    expect([a.status, b.status].every((s) => s === 200 || s === 403 || s === 409)).toBe(true);
    const encargados = await ctx.pg.query(
      `SELECT 1 FROM institution_members WHERE institution_id = $1 AND role = 'encargado' AND status = 'active'`,
      [id],
    );
    expect(encargados.rows).toHaveLength(1);
  });
});

describe('CU-21 · rehabilitar (A7, decisión V8)', () => {
  it('un revocado vuelve a invitado (no directo a activo) y recibe la invitación', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta();
    const mId = await agregarMiembro(id, docente.id, 'docente', 'revoked');
    const res = await accion(encargado.token, id, mId, 'rehabilitacion', { rol: 'docente' });
    expect(res.status).toBe(200);
    expect(res.body.miembro).toMatchObject({ estado: 'invited', rol: 'docente', ingreso_en: null });
    const correo = await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'invitacion_plantel' AND recipient = $1`, [
      docente.email,
    ]);
    expect(correo.rows).toHaveLength(1);
    const evento = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'member_reactivated' AND entity_id = $1`, [mId]);
    expect(evento.rows).toHaveLength(1);
  });

  it('solo aplica a revocados; exige rol', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta();
    const mId = await agregarMiembro(id, docente.id, 'docente', 'active');
    expect((await accion(encargado.token, id, mId, 'rehabilitacion', { rol: 'docente' })).status).toBe(409);
    expect((await accion(encargado.token, id, mId, 'rehabilitacion', {})).status).toBe(422);
  });
});

const misInvitaciones = (token: string) => ctx.request.get('/api/v1/docentes/me/invitaciones').set(bearer(token));
const responder = (token: string, miembroId: string, accionDocente: 'aceptacion' | 'rechazo') =>
  ctx.request.post(`/api/v1/docentes/me/invitaciones/${miembroId}/${accionDocente}`).set(bearer(token));

describe('CU-21 · el docente acepta o rechaza (A3)', () => {
  it('ve la invitación al iniciar sesión, la acepta y queda activo en la ludoteca', async () => {
    const { id, encargado } = await escuela('Escuela del Bosque');
    const docente = await cuenta();
    const alta = await invitar(encargado.token, id, { email: docente.email });
    const miembroId = alta.body.miembro.miembro_id as string;

    const lista = await misInvitaciones(docente.token);
    expect(lista.status).toBe(200);
    expect(lista.body.invitaciones).toEqual([
      expect.objectContaining({ miembro_id: miembroId, institucion_id: id, institucion_nombre: 'Escuela del Bosque', rol: 'docente' }),
    ]);

    const ok = await responder(docente.token, miembroId, 'aceptacion');
    expect(ok.status).toBe(200);
    expect(ok.body.institucion_id).toBe(id);
    const fila = await ctx.pg.query<{ status: string; joined_at: Date | null }>(
      `SELECT status, joined_at FROM institution_members WHERE id = $1`,
      [miembroId],
    );
    expect(fila.rows[0]!.status).toBe('active');
    expect(fila.rows[0]!.joined_at).not.toBeNull();
    const evento = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'member_accepted' AND entity_id = $1`, [miembroId]);
    expect(evento.rows).toHaveLength(1);
    // Ya no figura como pendiente y no se puede aceptar dos veces.
    expect((await misInvitaciones(docente.token)).body.invitaciones).toEqual([]);
    expect((await responder(docente.token, miembroId, 'aceptacion')).status).toBe(404);
  });

  it('rechazar la deja revocada (V8 b) y avisa a los encargados', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta();
    const miembroId = (await invitar(encargado.token, id, { email: docente.email })).body.miembro.miembro_id as string;

    expect((await responder(docente.token, miembroId, 'rechazo')).status).toBe(204);
    const fila = await ctx.pg.query<{ status: string }>(`SELECT status FROM institution_members WHERE id = $1`, [miembroId]);
    expect(fila.rows[0]!.status).toBe('revoked');
    const evento = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'member_invitation_declined' AND entity_id = $1`, [
      miembroId,
    ]);
    expect(evento.rows).toHaveLength(1);
    const aviso = await ctx.pg.query(
      `SELECT 1 FROM notifications WHERE recipient_user_id = $1 AND type = 'invitacion_plantel_rechazada'`,
      [encargado.id],
    );
    expect(aviso.rows).toHaveLength(1);
  });

  it('nadie acepta la invitación de otro', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta();
    const miembroId = (await invitar(encargado.token, id, { email: docente.email })).body.miembro.miembro_id as string;
    const intruso = await cuenta();
    expect((await responder(intruso.token, miembroId, 'aceptacion')).status).toBe(404);
    expect((await responder(intruso.token, miembroId, 'rechazo')).status).toBe(404);
    expect((await responder(intruso.token, 'no-es-uuid', 'aceptacion')).status).toBe(404);
  });

  it('RN-21.1: aceptar otra escuela no afecta la membresía que ya tenía', async () => {
    const a = await escuela();
    const b = await escuela();
    const docente = await cuenta();
    await agregarMiembro(a.id, docente.id, 'docente', 'active');
    const miembroB = (await invitar(b.encargado.token, b.id, { email: docente.email })).body.miembro.miembro_id as string;
    expect((await responder(docente.token, miembroB, 'aceptacion')).status).toBe(200);
    const activas = await ctx.pg.query(`SELECT 1 FROM institution_members WHERE user_id = $1 AND status = 'active'`, [docente.id]);
    expect(activas.rows).toHaveLength(2);
  });

  it('V8: la invitación a un correo sin cuenta se reclama solo con el correo VERIFICADO', async () => {
    const { id, encargado } = await escuela();
    const email = `${randomUUID()}@futuro-docente.edu.ar`;
    const miembroId = (await invitar(encargado.token, id, { email, invitar_sin_cuenta: true })).body.miembro.miembro_id as string;

    // Se registra con ese correo pero todavía no lo verificó: no ve ni puede tomar la invitación.
    await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Nueva Docente', acepta_terminos: true });
    const sinVerificar = (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
    expect((await misInvitaciones(sinVerificar)).body.invitaciones).toEqual([]);
    expect((await responder(sinVerificar, miembroId, 'aceptacion')).status).toBe(404);

    // Verificado: la ve y la acepta; la membresía queda a nombre de su cuenta.
    await ctx.pg.query(`UPDATE users SET email_verified = true WHERE email = $1`, [email]);
    const verificado = (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
    expect((await misInvitaciones(verificado)).body.invitaciones).toHaveLength(1);
    expect((await responder(verificado, miembroId, 'aceptacion')).status).toBe(200);
    const fila = await ctx.pg.query<{ user_id: string; status: string }>(
      `SELECT m.user_id, m.status FROM institution_members m WHERE m.id = $1`,
      [miembroId],
    );
    const usuarioId = (await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email])).rows[0]!.id;
    expect(fila.rows[0]).toEqual({ user_id: usuarioId, status: 'active' });
  });

  it('sin sesión → 401', async () => {
    expect((await ctx.request.get('/api/v1/docentes/me/invitaciones')).status).toBe(401);
  });
});

describe('CU-21 · una invitación sin aceptar no da acceso', () => {
  it('/instituciones/mine no muestra la escuela hasta que el docente acepta', async () => {
    const { id, encargado } = await escuela();
    const docente = await cuenta();
    const miembroId = (await invitar(encargado.token, id, { email: docente.email })).body.miembro.miembro_id as string;
    const antes = await ctx.request.get('/api/v1/instituciones/mine').set(bearer(docente.token));
    expect(antes.body.institucion_id).toBeNull();
    await responder(docente.token, miembroId, 'aceptacion');
    const despues = await ctx.request.get('/api/v1/instituciones/mine').set(bearer(docente.token));
    expect(despues.body.institucion_id).toBe(id);
  });
});
