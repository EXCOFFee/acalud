import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, escenariosB2B } from './helpers/b2b';

// CU-26 (v2) · Cargar Sesión Áulica de Uso — docente (o encargado en rol áulico).
let ctx: CtxApp;
let b2b: ReturnType<typeof escenariosB2B>;
let admin: string;

beforeAll(async () => {
  ctx = await levantarApp();
  b2b = escenariosB2B(ctx);
  admin = (await b2b.cuenta('admin')).token;
});

afterAll(async () => {
  await ctx?.detener();
});

const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

/** Escuela activa con un docente que retiró el primer ejemplar (CU-23). */
async function escenario() {
  const j = await b2b.juego(`Tangram ${randomUUID().slice(0, 4)}`, 2);
  const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 2 }]);
  const ejemplares = await b2b.activar(admin, s.suscripcionId);
  const docente = await b2b.miembro(s.institucionId);
  const p = await ctx.request
    .post(`/api/v1/instituciones/${s.institucionId}/ludoteca/prestamos`)
    .set(bearer(s.encargado.token))
    .send({ ejemplar_id: ejemplares[0], docente_miembro_id: docente.miembroId, curso: '5° B' });
  expect(p.status).toBe(201);
  return { ...s, juego: j, ejemplares, docente, prestamoId: p.body.prestamo_id as string };
}
type Esc = Awaited<ReturnType<typeof escenario>>;

const formulario = (e: Esc, token = e.docente.token) => ctx.request.get(`/api/v1/instituciones/${e.institucionId}/ludoteca/sesiones/formulario`).set(bearer(token));
const guardar = (e: Esc, body: Record<string, unknown>, opts: { token?: string; clave?: string } = {}) => {
  const r = ctx.request.post(`/api/v1/instituciones/${e.institucionId}/ludoteca/sesiones`).set(bearer(opts.token ?? e.docente.token));
  if (opts.clave) r.set('Idempotency-Key', opts.clave);
  return r.send(body);
};
const nucleo = (e: Esc, plantillaId: string, extra: Record<string, unknown> = {}) => ({
  prestamo_id: e.prestamoId,
  plantilla_id: plantillaId,
  fecha: hoy(),
  curso: '5° B',
  alumnos: 27,
  duracion: 40,
  satisfaccion: 5,
  ...extra,
});

/** CU-25: el Encargado publica una versión con un campo de cada tipo. */
async function publicarCuestionario(e: Esc, versionBase: number) {
  const r = await ctx.request
    .post(`/api/v1/instituciones/${e.institucionId}/cuestionario-pi/versiones`)
    .set(bearer(e.encargado.token))
    .send({
      version_base: versionBase,
      titulo: `PI v${versionBase + 1}`,
      declaracion_privacidad: true,
      campos: [
        { clave: 'trabajo_equipo', etiqueta: '¿Cómo fue el trabajo en equipo?', tipo: 'scale_1_5', obligatorio: true },
        { clave: 'clima', etiqueta: 'Clima del aula', tipo: 'single_choice', opciones: ['Tranquilo', 'Disperso'], obligatorio: false },
        { clave: 'habilidades', etiqueta: 'Habilidades', tipo: 'multi_choice', opciones: ['Cooperación', 'Comunicación'], obligatorio: false },
        { clave: 'curricular', etiqueta: '¿Vínculo curricular?', tipo: 'boolean', obligatorio: false },
        { clave: 'nota', etiqueta: 'Observación breve', tipo: 'short_text', obligatorio: false },
      ],
    });
  expect(r.status).toBe(201);
}

describe('CU-26 · cargar sesión áulica', () => {
  it('pasos 1–4: préstamos propios y la versión vigente (base, solo núcleo)', async () => {
    const e = await escenario();
    const f = await formulario(e);
    expect(f.status).toBe(200);
    expect(f.body.prestamos).toEqual([expect.objectContaining({ id: e.prestamoId, curso: '5° B', sesiones: 0, habilitado: true, devuelto_en: null })]);
    expect(f.body.plantilla).toMatchObject({ version: 1, titulo: 'Seguimiento Estándar Acalud', campos: [] });
  });

  it('pasos 5–9: guarda el núcleo y cada respuesta en su columna, audita y suma al préstamo (N:1)', async () => {
    const e = await escenario();
    await publicarCuestionario(e, 1);
    const f = await formulario(e);
    const c = Object.fromEntries((f.body.plantilla.campos as { id: string; etiqueta: string }[]).map((x) => [x.etiqueta, x.id]));
    const res = await guardar(
      e,
      nucleo(e, f.body.plantilla.id, {
        respuestas: [
          { campo_id: c['¿Cómo fue el trabajo en equipo?'], valor: 4 },
          { campo_id: c['Clima del aula'], valor: 'Disperso' },
          { campo_id: c['Habilidades'], valor: ['Cooperación', 'Comunicación'] },
          { campo_id: c['¿Vínculo curricular?'], valor: true },
          { campo_id: c['Observación breve'], valor: '' },
        ],
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ version_actualizada: false, repetida: false });
    const s = (await ctx.pg.query(`SELECT * FROM game_sessions WHERE id = $1`, [res.body.sesion_id])).rows[0];
    expect(s).toMatchObject({ physical_loan_id: e.prestamoId, product_id: e.juego, teacher_member_id: e.docente.miembroId, course_group: '5° B', student_count: 27, duration_minutes: 40, general_satisfaction: 5 });
    const a = await ctx.pg.query<{ field_id: string; value_number: string | null; value_text: string | null; value_boolean: boolean | null; value_json: string[] | null }>(
      `SELECT field_id, value_number, value_text, value_boolean, value_json FROM session_field_answers WHERE session_id = $1`,
      [res.body.sesion_id],
    );
    expect(a.rows).toHaveLength(4); // el texto opcional vacío no genera fila (RN-09)
    const por = Object.fromEntries(a.rows.map((x) => [x.field_id, x]));
    expect(Number(por[c['¿Cómo fue el trabajo en equipo?']!]!.value_number)).toBe(4);
    expect(por[c['Clima del aula']!]!.value_text).toBe('Disperso');
    expect(por[c['Habilidades']!]!.value_json).toEqual(['Cooperación', 'Comunicación']);
    expect(por[c['¿Vínculo curricular?']!]!.value_boolean).toBe(true);
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'game_session_recorded' AND entity_id = $1 AND module = 'b2b'`, [res.body.sesion_id])).rows).toHaveLength(1);
    // A4: otra sesión con el mismo préstamo.
    expect((await guardar(e, nucleo(e, f.body.plantilla.id, { curso: '5° C', respuestas: [{ campo_id: c['¿Cómo fue el trabajo en equipo?'], valor: 3 }] }))).status).toBe(201);
    expect((await formulario(e)).body.prestamos[0].sesiones).toBe(2);
  });

  it('A3: rangos del núcleo, fecha anterior al retiro y obligatorios del PI → 422 con cada campo', async () => {
    const e = await escenario();
    await publicarCuestionario(e, 1);
    const f = await formulario(e);
    const ayer = new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
    const res = await guardar(e, nucleo(e, f.body.plantilla.id, { fecha: ayer, alumnos: 0, duracion: 500, satisfaccion: 0 }));
    expect(res.status).toBe(422);
    expect(res.body.type).toBe('urn:acalud:problema:sesion-invalida');
    const campos = (res.body.errores as { campo: string }[]).map((x) => x.campo);
    expect(campos.slice(0, 4)).toEqual(['fecha', 'alumnos', 'duracion', 'satisfaccion']);
    expect(campos[4]).toBe(f.body.plantilla.campos[0].id); // el obligatorio sin responder
    expect((await ctx.pg.query(`SELECT 1 FROM game_sessions WHERE physical_loan_id = $1`, [e.prestamoId])).rows).toHaveLength(0);
  });

  it('A5: se publicó otra versión durante la carga → se guarda con la versión iniciada y avisa', async () => {
    const e = await escenario();
    const f = await formulario(e); // v1
    await publicarCuestionario(e, 1); // ahora rige la v2
    const res = await guardar(e, nucleo(e, f.body.plantilla.id));
    expect(res.status).toBe(201);
    expect(res.body.version_actualizada).toBe(true);
    const t = await ctx.pg.query<{ template_id: string }>(`SELECT template_id FROM game_sessions WHERE id = $1`, [res.body.sesion_id]);
    expect(t.rows[0]!.template_id).toBe(f.body.plantilla.id);
  });

  it('Idempotency-Key: dos envíos con la misma clave → una sola sesión', async () => {
    const e = await escenario();
    const f = await formulario(e);
    const clave = randomUUID();
    const [r1, r2] = await Promise.all([guardar(e, nucleo(e, f.body.plantilla.id), { clave }), guardar(e, nucleo(e, f.body.plantilla.id), { clave })]);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    expect(r1.body.sesion_id).toBe(r2.body.sesion_id);
    expect([r1.body.repetida, r2.body.repetida].sort()).toEqual([false, true]);
    expect((await ctx.pg.query(`SELECT 1 FROM game_sessions WHERE physical_loan_id = $1`, [e.prestamoId])).rows).toHaveLength(1);
  });

  it('RN-26.1: no se carga sobre el préstamo de otro docente', async () => {
    const e = await escenario();
    const f = await formulario(e);
    const otro = await b2b.miembro(e.institucionId);
    const res = await guardar(e, nucleo(e, f.body.plantilla.id), { token: otro.token });
    expect(res.status).toBe(403);
    expect(res.body.detail).toBe('Solo podés cargar sesiones sobre préstamos de juegos que retiraste vos.');
  });

  it('A1: sin préstamos → 409 con el mensaje del CU; invitación pendiente → 403', async () => {
    const e = await escenario();
    const sin = await b2b.miembro(e.institucionId);
    const r = await formulario(e, sin.token);
    expect(r.status).toBe(409);
    expect(r.body.type).toBe('urn:acalud:problema:sin-prestamos');
    expect(r.body.detail).toBe('Todavía no tenés juegos retirados de la ludoteca para registrar una sesión. Consultá los títulos disponibles y pedí tu primer préstamo al Encargado.');
    const invitado = await b2b.miembro(e.institucionId, 'invited');
    expect((await formulario(e, invitado.token)).status).toBe(403);
  });

  it('A6: en baja (retiring) se sigue cargando; con la suscripción cerrada, no', async () => {
    const e = await escenario();
    const f = await formulario(e);
    await ctx.pg.query(`UPDATE subscriptions SET status = 'cancellation_requested' WHERE id = $1`, [e.suscripcionId]);
    expect((await guardar(e, nucleo(e, f.body.plantilla.id))).status).toBe(201);
    // Cierre: devuelve el préstamo y retira la flota (fn_validate_subscription_close).
    await ctx.request.post(`/api/v1/instituciones/${e.institucionId}/ludoteca/prestamos/${e.prestamoId}/devolucion`).set(bearer(e.encargado.token)).send({ condicion: 'intact' });
    await ctx.pg.query(`UPDATE physical_copies SET location_status = 'warehouse', current_subscription_id = NULL WHERE current_subscription_id = $1`, [e.suscripcionId]);
    await ctx.pg.query(`UPDATE subscriptions SET status = 'closed' WHERE id = $1`, [e.suscripcionId]);
    expect((await formulario(e)).body.prestamos[0].habilitado).toBe(false);
    const res = await guardar(e, nucleo(e, f.body.plantilla.id));
    expect(res.status).toBe(409);
    expect(res.body.type).toBe('urn:acalud:problema:sesiones-cerradas');
  });

  it('A2: escuela sin ninguna plantilla → se crea la base y se carga con el núcleo', async () => {
    const e = await escenario();
    await ctx.pg.query(`DELETE FROM pi_form_templates WHERE institution_id = $1`, [e.institucionId]);
    const f = await formulario(e);
    expect(f.body.plantilla).toMatchObject({ version: 1, titulo: 'Seguimiento Estándar Acalud', campos: [] });
    expect((await guardar(e, nucleo(e, f.body.plantilla.id))).status).toBe(201);
  });
});

describe('CU-27 · ver mis sesiones', () => {
  const misSesiones = (e: Esc, qs = '', token = e.docente.token) => ctx.request.get(`/api/v1/instituciones/${e.institucionId}/ludoteca/sesiones${qs}`).set(bearer(token));
  const detalle = (e: Esc, id: string, token = e.docente.token) => ctx.request.get(`/api/v1/instituciones/${e.institucionId}/ludoteca/sesiones/${id}`).set(bearer(token));
  const ayer = () => new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

  /** Préstamo de ayer para poder cargar sesiones en dos fechas distintas. */
  async function conSesiones() {
    const e = await escenario();
    await ctx.pg.query(`UPDATE physical_loans SET loaned_at = now() - interval '2 days' WHERE id = $1`, [e.prestamoId]);
    const f = await formulario(e);
    const s1 = await guardar(e, nucleo(e, f.body.plantilla.id, { fecha: ayer(), curso: '4° A', satisfaccion: 3 }));
    const s2 = await guardar(e, nucleo(e, f.body.plantilla.id, { curso: '4° B', satisfaccion: 5 }));
    return { e, plantillaV1: f.body.plantilla.id as string, s1: s1.body.sesion_id as string, s2: s2.body.sesion_id as string };
  }

  it('pasos 1–3: solo las propias, de la más reciente a la más antigua, con resumen y versión', async () => {
    const { e, s1, s2 } = await conSesiones();
    // Otro docente de la misma escuela con su propia sesión: no aparece (RN-27.1).
    const otro = await b2b.miembro(e.institucionId);
    const p2 = await ctx.request
      .post(`/api/v1/instituciones/${e.institucionId}/ludoteca/prestamos`)
      .set(bearer(e.encargado.token))
      .send({ ejemplar_id: e.ejemplares[1], docente_miembro_id: otro.miembroId, curso: '6° A' });
    const fo = await formulario(e, otro.token);
    await guardar({ ...e, prestamoId: p2.body.prestamo_id }, nucleo({ ...e, prestamoId: p2.body.prestamo_id }, fo.body.plantilla.id), { token: otro.token });

    const r = await misSesiones(e);
    expect(r.status).toBe(200);
    expect(r.body.items.map((x: { id: string }) => x.id)).toEqual([s2, s1]);
    expect(r.body.items[0]).toMatchObject({ curso: '4° B', alumnos: 27, duracion: 40, satisfaccion: 5, version: 1, producto_id: e.juego });
    expect(r.body.resumen).toEqual({ total: 2, juegos: 1, satisfaccion_promedio: 4 });
    expect(r.body).toMatchObject({ pagina: 1, total_paginas: 1, carga_habilitada: true });
    expect(r.body.juegos).toEqual([{ id: e.juego, titulo: expect.any(String) }]);
  });

  it('paso 4 / A3: filtros recalculan el resumen; fechas invertidas → 422 con el texto del CU', async () => {
    const { e, s1 } = await conSesiones();
    const r = await misSesiones(e, `?hasta=${ayer()}&curso=4°%20A`);
    expect(r.body.items.map((x: { id: string }) => x.id)).toEqual([s1]);
    expect(r.body.resumen).toEqual({ total: 1, juegos: 1, satisfaccion_promedio: 3 });
    expect((await misSesiones(e, '?curso=9°')).body).toMatchObject({ items: [], resumen: { total: 0, satisfaccion_promedio: null } });
    const inv = await misSesiones(e, `?desde=${hoy()}&hasta=${ayer()}`);
    expect(inv.status).toBe(422);
    expect(inv.body.detail).toBe('La fecha inicial no puede ser posterior a la fecha final');
  });

  it('pasos 5–7 / RN-05: el detalle usa la versión con la que se cargó, con "sin respuesta" en null', async () => {
    const e = await escenario();
    await publicarCuestionario(e, 1);
    const f = await formulario(e);
    const c = f.body.plantilla.campos as { id: string; etiqueta: string }[];
    const g = await guardar(
      e,
      nucleo(e, f.body.plantilla.id, {
        respuestas: [
          { campo_id: c[0]!.id, valor: 4 },
          { campo_id: c[2]!.id, valor: ['Comunicación'] },
          { campo_id: c[3]!.id, valor: false },
        ],
      }),
    );
    await publicarCuestionario(e, 2); // la escuela cambia el cuestionario después
    const d = await detalle(e, g.body.sesion_id);
    expect(d.status).toBe(200);
    expect(d.body).toMatchObject({ curso: '5° B', alumnos: 27, satisfaccion: 5, plantilla: { titulo: 'PI v2', version: 2 }, prestamo: { devuelto_en: null } });
    expect(d.body.respuestas).toEqual([
      { etiqueta: '¿Cómo fue el trabajo en equipo?', tipo: 'scale_1_5', opciones: null, valor: 4 },
      { etiqueta: 'Clima del aula', tipo: 'single_choice', opciones: ['Tranquilo', 'Disperso'], valor: null },
      { etiqueta: 'Habilidades', tipo: 'multi_choice', opciones: ['Cooperación', 'Comunicación'], valor: ['Comunicación'] },
      { etiqueta: '¿Vínculo curricular?', tipo: 'boolean', opciones: null, valor: false },
      { etiqueta: 'Observación breve', tipo: 'short_text', opciones: null, valor: null },
    ]);
  });

  it('A1: la sesión de otro docente → 403 con el texto del CU; inexistente → 404', async () => {
    const { e, s1 } = await conSesiones();
    const otro = await b2b.miembro(e.institucionId);
    const r = await detalle(e, s1, otro.token);
    expect(r.status).toBe(403);
    expect(r.body.detail).toBe('No tenés permisos para visualizar esta sesión.');
    expect((await detalle(e, randomUUID())).status).toBe(404);
    // Revocado: sin acceso al historial.
    await ctx.pg.query(`UPDATE institution_members SET status = 'revoked', revoked_at = now() WHERE id = $1`, [e.docente.miembroId]);
    expect((await misSesiones(e)).status).toBe(403);
  });

  it('A2 / A4: sin sesiones → lista vacía; con la suscripción cerrada se consulta pero sin "Cargar Nueva Sesión"', async () => {
    const e = await escenario();
    expect((await misSesiones(e)).body).toMatchObject({ items: [], resumen: { total: 0 }, carga_habilitada: true });
    await ctx.request.post(`/api/v1/instituciones/${e.institucionId}/ludoteca/prestamos/${e.prestamoId}/devolucion`).set(bearer(e.encargado.token)).send({ condicion: 'intact' });
    await ctx.pg.query(`UPDATE physical_copies SET location_status = 'warehouse', current_subscription_id = NULL WHERE current_subscription_id = $1`, [e.suscripcionId]);
    await ctx.pg.query(`UPDATE subscriptions SET status = 'closed' WHERE id = $1`, [e.suscripcionId]);
    const r = await misSesiones(e);
    expect(r.status).toBe(200);
    expect(r.body.carga_habilitada).toBe(false);
  });

  it('A5: con dos escuelas, cada una muestra solo sus sesiones', async () => {
    const { e } = await conSesiones();
    const otra = await escenario();
    // El mismo usuario docente es miembro también de la otra escuela, sin sesiones allí.
    await ctx.pg.query(
      `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at) VALUES ($1, $2, $3, 'docente', 'active', now())`,
      [otra.institucionId, e.docente.id, e.docente.email],
    );
    const r = await ctx.request.get(`/api/v1/instituciones/${otra.institucionId}/ludoteca/sesiones`).set(bearer(e.docente.token));
    expect(r.status).toBe(200);
    expect(r.body.items).toEqual([]);
  });
});
