import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, type Cuenta, escenariosB2B } from './helpers/b2b';

// CU-22 (v2) · Consultar Catálogo y Disponibilidad de Ludoteca — Docente y Encargado.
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

/** Miembro de la escuela con el rol y estado dados (el alta real es CU-21). */
async function miembro(institucionId: string, estado: 'active' | 'invited' | 'revoked' = 'active'): Promise<Cuenta & { miembroId: string }> {
  const c = await b2b.cuenta();
  const m = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at)
       VALUES ($1, $2, $3, 'docente', $4::varchar, CASE WHEN $4::varchar = 'active' THEN now() END) RETURNING id`,
      [institucionId, c.id, c.email, estado],
    )
  ).rows[0]!.id;
  return { ...c, miembroId: m };
}

/**
 * Escuela con ludoteca activa: "Fracciones" (3 ejemplares: 1 libre, 1 prestado, 1 dañado) y
 * "Geometría" (2 libres, uno con faltante menor). Etiquetas pedagógicas para los filtros.
 */
async function escuelaConLudoteca() {
  const fr = await b2b.juego(`Fracciones ${randomUUID().slice(0, 4)}`, 3);
  const ge = await b2b.juego(`Geometría ${randomUUID().slice(0, 4)}`, 2);
  const s = await b2b.suscripcion(admin, [
    { juego: fr, cantidad: 3 },
    { juego: ge, cantidad: 2 },
  ]);
  const ficha = (await ctx.request.get(`/api/v1/admin/suscripciones/${s.suscripcionId}`).set(bearer(admin))).body as { items: { cantidad: number; disponibles: { id: string }[] }[] };
  const ids = ficha.items.flatMap((i) => i.disponibles.slice(0, i.cantidad).map((d) => d.id));
  expect((await ctx.request.post(`/api/v1/admin/suscripciones/${s.suscripcionId}/activacion`).set(bearer(admin)).send({ ejemplares: ids })).status).toBe(200);

  const copias = (pid: string) => ctx.pg.query<{ id: string }>(`SELECT id FROM physical_copies WHERE product_id = $1 ORDER BY asset_code`, [pid]);
  const [f1, f2, f3] = (await copias(fr)).rows.map((r) => r.id);
  const [g1] = (await copias(ge)).rows.map((r) => r.id);
  const docente = await miembro(s.institucionId);
  const encargadoMiembro = (await ctx.pg.query<{ id: string }>(`SELECT id FROM institution_members WHERE institution_id = $1 AND role = 'encargado'`, [s.institucionId])).rows[0]!.id;
  // Como lo hará CU-23: primero el préstamo (el trigger exige el ejemplar en estantería), después on_loan.
  await ctx.pg.query(
    `INSERT INTO physical_loans (subscription_id, physical_copy_id, teacher_member_id, handled_by_member_id, course_group) VALUES ($1, $2, $3, $4, '4.º B')`,
    [s.suscripcionId, f2, docente.miembroId, encargadoMiembro],
  );
  await ctx.pg.query(`UPDATE physical_copies SET location_status = 'on_loan' WHERE id = $1`, [f2]);
  await ctx.pg.query(`UPDATE physical_copies SET condition_status = 'damaged' WHERE id = $1`, [f3]);
  await ctx.pg.query(`UPDATE physical_copies SET condition_status = 'incomplete' WHERE id = $1`, [g1]);

  // Etiquetas para los filtros: Geometría dura 20' y es para 2–4 jugadores con "Trabajo en equipo".
  const skill = (await ctx.pg.query<{ id: string }>(`INSERT INTO soft_skills (name) VALUES ($1) RETURNING id`, [`Trabajo en equipo ${randomUUID().slice(0, 4)}`])).rows[0]!.id;
  await ctx.pg.query(`INSERT INTO product_soft_skills (product_id, soft_skill_id) VALUES ($1, $2)`, [ge, skill]);
  await ctx.pg.query(`UPDATE products SET duration_minutes = 20, min_players = 2, max_players = 4, pedagogical_summary = 'Figuras y perímetros', tutorial_url = 'https://video.test/geo' WHERE id = $1`, [ge]);
  await ctx.pg.query(`UPDATE products SET duration_minutes = 45 WHERE id = $1`, [fr]);
  return { ...s, fr, ge, skill, docente, f1, f2 };
}

const catalogo = (inst: string, token: string, q: Record<string, string | number> = {}) =>
  ctx.request.get(`/api/v1/instituciones/${inst}/ludoteca/catalogo`).query(q).set(bearer(token));
const ficha = (inst: string, producto: string, token: string) => ctx.request.get(`/api/v1/instituciones/${inst}/ludoteca/catalogo/${producto}`).set(bearer(token));

describe('CU-22 · catálogo y disponibilidad (pasos 1–5)', () => {
  it('disponibilidad en el momento por juego (RN-04) y sin datos comerciales (RN-01)', async () => {
    const e = await escuelaConLudoteca();
    const res = await catalogo(e.institucionId, e.docente.token);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ rol: 'docente', estado_suscripcion: 'active', prestamos_habilitados: true, en_preparacion: false });
    const porId = Object.fromEntries(res.body.juegos.map((j: { producto_id: string }) => [j.producto_id, j]));
    expect(porId[e.fr]).toMatchObject({ disponibles: 1, prestados: 1, no_disponibles: 1, total: 3, alguno_incompleto: false });
    expect(porId[e.ge]).toMatchObject({ disponibles: 2, prestados: 0, no_disponibles: 0, total: 2, alguno_incompleto: true });
    expect(JSON.stringify(res.body)).not.toMatch(/price|precio|stock|descuento|asset|codigo/);
  });

  it('filtros: título, solo disponibles, habilidad, duración y jugadores (A4: sin coincidencias → lista vacía)', async () => {
    const e = await escuelaConLudoteca();
    const ids = async (q: Record<string, string | number>) => (await catalogo(e.institucionId, e.encargado.token, q)).body.juegos.map((j: { producto_id: string }) => j.producto_id);
    expect(await ids({ q: 'Geometr' })).toEqual([e.ge]);
    expect(await ids({ habilidad_id: e.skill })).toEqual([e.ge]);
    expect(await ids({ duracion_max: 30 })).toEqual([e.ge]);
    expect(await ids({ jugadores: 6 })).toEqual([e.fr]); // Fracciones no tiene límite cargado
    // Todos los ejemplares libres de Fracciones prestados → "Solo disponibles ahora" lo oculta.
    await ctx.pg.query(`UPDATE physical_copies SET condition_status = 'damaged' WHERE id = $1`, [e.f1]);
    expect(await ids({ solo_disponibles: 'true' })).toEqual([e.ge]);
    expect(await ids({ q: 'inexistente' })).toEqual([]);
    const opciones = (await catalogo(e.institucionId, e.encargado.token)).body.opciones;
    expect(opciones.habilidades.map((h: { id: string }) => h.id)).toContain(e.skill);
  });
});

describe('CU-22 · ficha del juego (pasos 6–7, RN-22.2)', () => {
  it('el docente ve la ficha pedagógica sin los ejemplares; el encargado ve además el detalle con el préstamo', async () => {
    const e = await escuelaConLudoteca();
    const doc = await ficha(e.institucionId, e.ge, e.docente.token);
    expect(doc.status).toBe(200);
    expect(doc.body).toMatchObject({
      rol: 'docente',
      ejemplares: null,
      tiene_prestamo_activo: false,
      ficha: { resumen_pedagogico: 'Figuras y perímetros', tutorial_url: 'https://video.test/geo', disponibles: 2, alguno_incompleto: true },
    });
    // El docente con un préstamo abierto de Fracciones accede a cargar sesión (CU-26).
    expect((await ficha(e.institucionId, e.fr, e.docente.token)).body.tiene_prestamo_activo).toBe(true);

    const enc = await ficha(e.institucionId, e.fr, e.encargado.token);
    const prestado = (enc.body.ejemplares as { id: string; prestamo: { curso: string; docente: string } | null }[]).find((x) => x.id === e.f2)!;
    expect(prestado.prestamo).toMatchObject({ curso: '4.º B', docente: 'Elena Encargada' });
    expect(enc.body.ejemplares).toHaveLength(3);
  });

  it('un juego que no está en la ludoteca de la escuela → 404 (RN-22.1)', async () => {
    const e = await escuelaConLudoteca();
    const otro = await b2b.juego('Del depósito', 1);
    expect((await ficha(e.institucionId, otro, e.encargado.token)).status).toBe(404);
  });
});

describe('CU-22 · estados de la ludoteca (A2, A3)', () => {
  it('A3: en mora se consulta en solo lectura, sin préstamos nuevos', async () => {
    const e = await escuelaConLudoteca();
    await ctx.pg.query(`UPDATE subscriptions SET status = 'past_due' WHERE id = $1`, [e.suscripcionId]);
    const res = await catalogo(e.institucionId, e.docente.token);
    expect(res.body).toMatchObject({ estado_suscripcion: 'past_due', prestamos_habilitados: false });
    expect(res.body.juegos).toHaveLength(2);
  });

  it('A2: sin suscripción, pendiente de pago o activa sin ejemplares todavía', async () => {
    const j = await b2b.juego('Pendiente', 1);
    const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }]);
    expect((await catalogo(s.institucionId, s.encargado.token)).body).toMatchObject({ estado_suscripcion: 'pending_payment', juegos: [], en_preparacion: false });
    await ctx.pg.query(`UPDATE subscriptions SET status = 'active' WHERE id = $1`, [s.suscripcionId]);
    expect((await catalogo(s.institucionId, s.encargado.token)).body).toMatchObject({ estado_suscripcion: 'active', en_preparacion: true });
  });
});

describe('CU-22 A7 · consulta por código escaneado en la APK (V97)', () => {
  const NO_CORRESPONDE = 'Este ejemplar no corresponde a la ludoteca activa';
  const escanear = (inst: string, codigo: string, token: string) =>
    ctx.request.get(`/api/v1/instituciones/${inst}/ludoteca/ejemplares/${encodeURIComponent(codigo)}`).set(bearer(token));
  const codigoDe = async (copiaId: string | undefined) =>
    (await ctx.pg.query<{ asset_code: string }>(`SELECT asset_code FROM physical_copies WHERE id = $1`, [copiaId])).rows[0]!.asset_code;

  it('encargado: juego, detalle físico y acciones según estado; sin distinguir mayúsculas y sin datos comerciales', async () => {
    const e = await escuelaConLudoteca();
    const prestamoId = (await ctx.pg.query<{ id: string }>(`SELECT id FROM physical_loans WHERE physical_copy_id = $1`, [e.f2])).rows[0]!.id;

    const prestado = await escanear(e.institucionId, (await codigoDe(e.f2)).toLowerCase(), e.encargado.token);
    expect(prestado.status).toBe(200);
    expect(prestado.body).toMatchObject({
      rol: 'encargado',
      producto: { id: e.fr },
      ejemplar: { id: e.f2, codigo: await codigoDe(e.f2), ubicacion: 'on_loan', condicion: 'intact', prestamo: { id: prestamoId, curso: '4.º B' } },
      mi_prestamo_id: null,
      acciones: ['ver_ficha', 'devolver'],
    });

    const libre = await escanear(e.institucionId, ` ${await codigoDe(e.f1)} `, e.encargado.token);
    expect(libre.body.acciones).toEqual(['ver_ficha', 'prestar', 'reportar']);
    expect(JSON.stringify(libre.body)).not.toMatch(/price|precio|stock|descuento/);
  });

  it('docente (RN-22.2): sin detalle físico; con su préstamo puede cargar la sesión', async () => {
    const e = await escuelaConLudoteca();
    const prestamoId = (await ctx.pg.query<{ id: string }>(`SELECT id FROM physical_loans WHERE physical_copy_id = $1`, [e.f2])).rows[0]!.id;
    const suyo = await escanear(e.institucionId, await codigoDe(e.f2), e.docente.token);
    expect(suyo.body).toEqual({
      rol: 'docente',
      producto: { id: e.fr, titulo: expect.any(String) },
      ejemplar: null,
      mi_prestamo_id: prestamoId,
      acciones: ['ver_ficha', 'cargar_sesion'],
    });
    const otro = await escanear(e.institucionId, await codigoDe(e.f1), e.docente.token);
    expect(otro.body).toMatchObject({ ejemplar: null, mi_prestamo_id: null, acciones: ['ver_ficha'] });
  });

  it('código de otra escuela, del depósito, inexistente o malformado → 404 con el texto del CU', async () => {
    const e = await escuelaConLudoteca();
    const otra = await escuelaConLudoteca();
    const deposito = await b2b.juego('Solo en depósito', 1);
    const codigoDeposito = (await ctx.pg.query<{ asset_code: string }>(`SELECT asset_code FROM physical_copies WHERE product_id = $1`, [deposito])).rows[0]!.asset_code;
    for (const codigo of [await codigoDe(otra.f1), codigoDeposito, 'ACA-NOEXISTE-0001', 'x', "ACA-1' OR '1'='1"]) {
      const res = await escanear(e.institucionId, codigo, e.encargado.token);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ type: 'urn:acalud:problema:ejemplar-no-corresponde', detail: NO_CORRESPONDE });
    }
  });

  it('A3: en mora solo consulta y devolución', async () => {
    const e = await escuelaConLudoteca();
    await ctx.pg.query(`UPDATE subscriptions SET status = 'past_due' WHERE id = $1`, [e.suscripcionId]);
    expect((await escanear(e.institucionId, await codigoDe(e.f1), e.encargado.token)).body.acciones).toEqual(['ver_ficha']);
    expect((await escanear(e.institucionId, await codigoDe(e.f2), e.encargado.token)).body.acciones).toEqual(['ver_ficha', 'devolver']);
  });

  it('A1: invitación pendiente → 403; cuenta ajena a la escuela → 404; sin sesión → 401', async () => {
    const e = await escuelaConLudoteca();
    const codigo = await codigoDe(e.f1);
    const invitado = await miembro(e.institucionId, 'invited');
    expect((await escanear(e.institucionId, codigo, invitado.token)).body.type).toBe('urn:acalud:problema:invitacion-pendiente');
    expect((await escanear(e.institucionId, codigo, (await b2b.cuenta()).token)).status).toBe(404);
    expect((await ctx.request.get(`/api/v1/instituciones/${e.institucionId}/ludoteca/ejemplares/${codigo}`)).status).toBe(401);
  });
});

describe('CU-22 · A1 y A5 membresías', () => {
  it('invitación pendiente → 403 con el type para ofrecer aceptarla; revocado → 403; ajeno → 404', async () => {
    const e = await escuelaConLudoteca();
    const invitado = await miembro(e.institucionId, 'invited');
    const inv = await catalogo(e.institucionId, invitado.token);
    expect(inv.status).toBe(403);
    expect(inv.body).toMatchObject({ type: 'urn:acalud:problema:invitacion-pendiente', detail: 'Tenés una invitación pendiente a esta escuela: aceptala para ver la ludoteca.' });
    const revocado = await miembro(e.institucionId, 'revoked');
    expect((await catalogo(e.institucionId, revocado.token)).body.type).toBe('urn:acalud:problema:miembro-revocado');
    expect((await catalogo(e.institucionId, (await b2b.cuenta()).token)).status).toBe(404);
  });

  it('A5: el selector lista solo las escuelas con membresía activa, con el rol', async () => {
    const e = await escuelaConLudoteca();
    const res = await ctx.request.get('/api/v1/instituciones/mine/membresias').set(bearer(e.docente.token));
    expect(res.body.escuelas).toEqual([{ id: e.institucionId, nombre: expect.any(String), rol: 'docente' }]);
  });
});
