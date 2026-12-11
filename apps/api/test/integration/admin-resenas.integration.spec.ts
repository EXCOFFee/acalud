import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, type Cuenta, escenariosB2B } from './helpers/b2b';

// CU-35 (v2) · Moderar Reseñas Pedagógicas — Backoffice.
// Las reseñas se siembran por SQL para cubrir estados y fuentes que el alta de CU-15 no produce directamente.
let ctx: CtxApp;
let b2b: ReturnType<typeof escenariosB2B>;
let admin: Cuenta;
let nivel: string;

beforeAll(async () => {
  ctx = await levantarApp();
  b2b = escenariosB2B(ctx);
  admin = await b2b.cuenta('admin');
  nivel = (await ctx.pg.query<{ id: string }>(`SELECT id FROM levels WHERE name = 'Primaria'`)).rows[0]!.id;
});

afterAll(async () => {
  await ctx?.detener();
});

const api = (metodo: 'get' | 'post', ruta: string, body: Record<string, unknown> = {}, token = admin.token) =>
  metodo === 'get'
    ? ctx.request.get(`/api/v1/admin/resenas${ruta}`).query(body).set(bearer(token))
    : ctx.request.post(`/api/v1/admin/resenas${ruta}`).set(bearer(token)).send(body);
const fila = async (id: string) =>
  (await ctx.pg.query<{ moderation_status: string; is_institutional_badge: boolean; comment: string; rating: number }>(
    `SELECT moderation_status, is_institutional_badge, comment, rating FROM reviews WHERE id = $1`,
    [id],
  )).rows[0]!;

/** Reseña B2C (respaldada por una orden pagada) o B2B (respaldada por la escuela de una suscripción). */
async function resena(opciones: { fuente?: 'b2c_order' | 'b2b_ludoteca'; estado?: 'published' | 'flagged' | 'hidden'; aval?: boolean } = {}) {
  const juego = `Juego ${randomUUID().slice(0, 6)}`;
  const producto = await b2b.juego(juego);
  const autor = await b2b.cuenta();
  let orden: string | null = null;
  let institucion: string | null = null;
  if ((opciones.fuente ?? 'b2c_order') === 'b2c_order') {
    orden = (
      await ctx.pg.query<{ id: string }>(
        `INSERT INTO orders (order_number, order_type, user_id, status, shipping_method, total_amount) VALUES ($1, 'b2c', $2, 'delivered', 'home_delivery', 9999) RETURNING id`,
        [`ACA-R${randomUUID().slice(0, 8)}`, autor.id],
      )
    ).rows[0]!.id;
  } else {
    institucion = (await b2b.suscripcion(admin.token, [{ juego: producto, cantidad: 1 }])).institucionId;
  }
  const r = (
    await ctx.pg.query<{ id: string; review_number: string }>(
      `INSERT INTO reviews (user_id, product_id, verification_source, order_id, institution_id, level_applied_id, rating, comment, moderation_status, is_institutional_badge)
       VALUES ($1, $2, $3, $4, $5, $6, 4, 'Muy bueno para trabajar fracciones con 4.º grado en equipos.', $7, $8) RETURNING id, review_number`,
      [autor.id, producto, opciones.fuente ?? 'b2c_order', orden, institucion, nivel, opciones.estado ?? 'published', opciones.aval ?? false],
    )
  ).rows[0]!;
  return { id: r.id, numero: Number(r.review_number), juego, autor, institucion };
}

describe('CU-35 · bandeja y ficha', () => {
  it('paso 3: reportadas primero, contadores, filtros por estado, fuente, juego y aval; A2 sin resultados', async () => {
    const pub = await resena();
    const rep = await resena({ estado: 'flagged' });
    const b = await api('get', '', { tamanio: 100 });
    expect(b.status).toBe(200);
    const ids = b.body.datos.map((x: { id: string }) => x.id);
    expect(ids.indexOf(rep.id)).toBeLessThan(ids.indexOf(pub.id));
    expect(b.body.contadores.reportadas).toBeGreaterThanOrEqual(1);
    expect(b.body.atajos_motivo).toHaveLength(3);
    const porJuego = await api('get', '', { producto: rep.juego });
    expect(porJuego.body.datos).toEqual([
      expect.objectContaining({ id: rep.id, numero: rep.numero, estado: 'flagged', fuente: 'b2c_order', nivel: 'Primaria', calificacion: 4, aval: false }),
    ]);
    expect((await api('get', '', { producto: rep.juego, estado: 'hidden' })).body.datos).toEqual([]);
    expect((await api('get', '', { fuente: 'b2b_ludoteca', aval: 'true', producto: rep.juego })).body.paginacion.total).toBe(0);
  });

  it('paso 5: contenido, trazabilidad (orden o escuela con su suscripción) y acciones', async () => {
    const c = await resena();
    const f = await api('get', `/${c.id}`);
    expect(f.body).toMatchObject({ numero: c.numero, calificacion: 4, nivel: 'Primaria', fuente: 'b2c_order', orden: { estado: 'delivered' }, institucion: null, acciones: ['ocultar'] });
    expect(f.body.comentario).toContain('fracciones');
    const e = await resena({ fuente: 'b2b_ludoteca' });
    const g = await api('get', `/${e.id}`);
    expect(g.body).toMatchObject({ fuente: 'b2b_ludoteca', orden: null, institucion: { id: e.institucion, estado_suscripcion: 'pending_payment' }, acciones: ['ocultar', 'otorgar_aval'] });
    expect((await api('get', `/${randomUUID()}`)).status).toBe(404);
  });
});

describe('CU-35 · moderación', () => {
  it('pasos 6–10: ocultar con motivo revoca el aval, audita, avisa al autor y no toca texto ni puntaje (RN-06)', async () => {
    const r = await resena({ fuente: 'b2b_ludoteca', estado: 'flagged', aval: true });
    const corto = await api('post', `/${r.id}/ocultamiento`, { motivo: 'feo' });
    expect(corto.status).toBe(422);
    expect(corto.body.errores).toEqual([{ campo: 'motivo', mensaje: 'Ingresá un motivo claro (mínimo 10 caracteres) para dejar constancia en auditoría y notificar al autor.' }]);
    const ok = await api('post', `/${r.id}/ocultamiento`, { motivo: 'Menciona nombres, DNI o diagnósticos de alumnos (RN-02).' });
    expect(ok.body).toEqual({ numero: r.numero, estado: 'hidden' });
    expect(await fila(r.id)).toMatchObject({ moderation_status: 'hidden', is_institutional_badge: false, rating: 4, comment: expect.stringContaining('fracciones') });
    const a = await ctx.pg.query<{ module: string; actor_user_id: string; new_values: { motivo: string } }>(
      `SELECT module, actor_user_id, new_values FROM audit_log WHERE entity_id = $1 AND action = 'review_hidden'`,
      [r.id],
    );
    expect(a.rows[0]).toMatchObject({ module: 'backoffice', actor_user_id: admin.id, new_values: { motivo: expect.stringContaining('RN-02') } });
    const mail = await ctx.pg.query<{ body: string }>(`SELECT body FROM outbox_emails WHERE template = 'resena_ocultada' AND recipient = $1`, [r.autor.email]);
    expect(mail.rows[0]!.body).toContain('RN-02');
    expect((await api('post', `/${r.id}/ocultamiento`, { motivo: 'Otra vez el mismo motivo' })).status).toBe(409);
  });

  it('A3 / V29: aprobar una reportada (review_approved) y restituir una oculta (review_published)', async () => {
    const rep = await resena({ estado: 'flagged' });
    expect((await api('post', `/${rep.id}/publicacion`, { nota: 'Revisado: cumple las pautas.' })).body).toEqual({ numero: rep.numero, estado: 'published' });
    const oc = await resena({ estado: 'hidden' });
    expect((await api('post', `/${oc.id}/publicacion`)).status).toBe(200);
    const acciones = await ctx.pg.query<{ entity_id: string; action: string }>(`SELECT entity_id, action FROM audit_log WHERE entity_id = ANY($1::uuid[])`, [[rep.id, oc.id]]);
    expect(acciones.rows).toEqual(expect.arrayContaining([{ entity_id: rep.id, action: 'review_approved' }, { entity_id: oc.id, action: 'review_published' }]));
    expect((await api('post', `/${rep.id}/publicacion`)).status).toBe(409); // ya publicada
    const f = await api('get', `/${rep.id}`);
    expect(f.body.historial).toEqual([expect.objectContaining({ accion: 'review_approved', datos: expect.objectContaining({ nota: 'Revisado: cumple las pautas.' }) })]);
  });

  it('A4 / A5 / RN-35.1: aval solo a publicada B2B; revocar; concurrencia', async () => {
    const e = await resena({ fuente: 'b2b_ludoteca' });
    const [x, y] = await Promise.all([api('post', `/${e.id}/aval`, { otorgar: true }), api('post', `/${e.id}/aval`, { otorgar: true })]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    expect((await fila(e.id)).is_institutional_badge).toBe(true);
    expect((await api('post', `/${e.id}/aval`, { otorgar: false })).body).toEqual({ numero: e.numero, aval: false });

    const particular = await resena();
    const no = await api('post', `/${particular.id}/aval`, { otorgar: true });
    expect(no.status).toBe(409);
    expect(no.body.detail).toBe('El Aval Institucional solo puede otorgarse a reseñas publicadas provenientes de instituciones educativas verificadas (ludoteca B2B).');
    const oculta = await resena({ fuente: 'b2b_ludoteca', estado: 'hidden' });
    expect((await api('post', `/${oculta.id}/aval`, { otorgar: true })).body.type).toBe('urn:acalud:problema:aval-no-elegible');
    const a = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'review_institutional_badge_updated'`, [e.id]);
    expect(a.rows).toHaveLength(2);
  });

  it('A1: sin rol admin → 403', async () => {
    const r = await resena();
    const comun = await b2b.cuenta();
    expect((await api('get', '', {}, comun.token)).status).toBe(403);
    expect((await api('post', `/${r.id}/ocultamiento`, { motivo: 'Lenguaje ofensivo o discriminatorio.' }, comun.token)).status).toBe(403);
    expect((await fila(r.id)).moderation_status).toBe('published');
  });
});

describe('V118 · ocultadas por datos de menores', () => {
  async function reportarMenores(id: string) {
    const lector = await b2b.cuenta();
    const r = await ctx.request.post(`/api/v1/resenas/${id}/reportes`).set(bearer(lector.token)).send({ motivo: 'datos_menores', detalle: 'Nombra a un alumno.' });
    expect(r.status).toBe(201);
  }

  it('van primero en la bandeja con su contador; el admin confirma el ocultamiento con motivo y avisa al autor', async () => {
    const rep = await resena({ estado: 'flagged' });
    const menores = await resena();
    const antes = (await api('get', '', { tamanio: 1 })).body.contadores.revision_menores as number;
    await reportarMenores(menores.id);

    const b = await api('get', '', { tamanio: 100 });
    expect(b.body.contadores.revision_menores).toBe(antes + 1);
    const ids = b.body.datos.map((x: { id: string }) => x.id);
    expect(ids.indexOf(menores.id)).toBeLessThan(ids.indexOf(rep.id));
    expect(b.body.datos.find((x: { id: string }) => x.id === menores.id)).toMatchObject({ estado: 'hidden', revision_pendiente: true });
    expect(b.body.datos.find((x: { id: string }) => x.id === rep.id)).toMatchObject({ revision_pendiente: false });

    const f = await api('get', `/${menores.id}`);
    expect(f.body).toMatchObject({ estado: 'hidden', revision_pendiente: true, acciones: ['restituir', 'ocultar'] });
    expect(f.body.historial.map((h: { accion: string }) => h.accion)).toEqual(['review_auto_hidden_minor_data']);

    const ok = await api('post', `/${menores.id}/ocultamiento`, { motivo: 'Menciona el nombre y el diagnóstico de un alumno (RN-02).' });
    expect(ok.body).toEqual({ numero: menores.numero, estado: 'hidden' });
    expect((await api('get', `/${menores.id}`)).body).toMatchObject({ revision_pendiente: false, acciones: ['restituir'] });
    const mail = await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'resena_ocultada' AND recipient = $1`, [menores.autor.email]);
    expect(mail.rows).toHaveLength(1);
    expect((await api('post', `/${menores.id}/ocultamiento`, { motivo: 'Otra vez el mismo motivo' })).status).toBe(409);
  });

  it('restituir una ocultada por datos de menores la vuelve a publicar y cierra la revisión', async () => {
    const r = await resena({ fuente: 'b2b_ludoteca', aval: true });
    await reportarMenores(r.id);
    expect(await fila(r.id)).toMatchObject({ moderation_status: 'hidden', is_institutional_badge: false });
    expect((await api('post', `/${r.id}/publicacion`)).status).toBe(200);
    expect((await fila(r.id)).moderation_status).toBe('published');
    expect((await api('get', `/${r.id}`)).body.revision_pendiente).toBe(false);
  });
});
