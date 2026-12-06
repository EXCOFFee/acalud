import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, type Cuenta, escenariosB2B } from './helpers/b2b';

// CU-15 (v2) · Publicar Reseña Pedagógica Verificada (RN-06 + V6, RN-02, RN-15.x, A1–A6).
let ctx: CtxApp;
let b2b: ReturnType<typeof escenariosB2B>;
let admin: Cuenta;
let primaria: string;
let superior: string;

const COMENTARIO = 'Funcionó muy bien en 4.º grado para trabajar fracciones en equipos.';

beforeAll(async () => {
  ctx = await levantarApp();
  b2b = escenariosB2B(ctx);
  admin = await b2b.cuenta('admin');
  const nivel = async (n: string) => (await ctx.pg.query<{ id: string }>(`SELECT id FROM levels WHERE name = $1`, [n])).rows[0]!.id;
  primaria = await nivel('Primaria');
  superior = await nivel('Superior / Adultos');
});

afterAll(async () => {
  await ctx?.detener();
});

const ruta = (juego: string, sufijo: string) => `/api/v1/catalogo/juegos/${juego}${sufijo}`;
const formulario = (juego: string, c: Cuenta) => ctx.request.get(ruta(juego, '/mi-resena')).set(bearer(c.token));
const publicar = (juego: string, c: Cuenta, body: Record<string, unknown>) => ctx.request.post(ruta(juego, '/resenas')).set(bearer(c.token)).send(body);
const editar = (juego: string, c: Cuenta, body: Record<string, unknown>) => ctx.request.put(ruta(juego, '/mi-resena')).set(bearer(c.token)).send(body);

/** Orden B2C del usuario con el juego, en el estado dado. */
async function compra(usuario: string, juego: string, estado = 'delivered'): Promise<{ id: string; numero: string }> {
  const numero = `ACA-R${randomUUID().slice(0, 8)}`;
  const id = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO orders (order_number, order_type, user_id, status, shipping_method, total_amount)
       VALUES ($1, 'b2c', $2, $3::order_status, 'home_delivery', 9999) RETURNING id`,
      [numero, usuario, estado],
    )
  ).rows[0]!.id;
  await ctx.pg.query(
    `INSERT INTO order_items (order_id, product_id, product_name_snapshot, quantity, unit_price) VALUES ($1, $2, 'Juego', 1, 9999)`,
    [id, juego],
  );
  return { id, numero };
}

/** Escuela con suscripción activa del juego; devuelve un docente miembro y la forma de prestarle un ejemplar. */
async function escuelaCon(juego: string) {
  const s = await b2b.suscripcion(admin.token, [{ juego, cantidad: 1 }]);
  const [copia] = await b2b.activar(admin.token, s.suscripcionId);
  const encargado = await b2b.encargadoDe(s.institucionId);
  const prestar = async (miembroId: string) => {
    await ctx.pg.query(
      `INSERT INTO physical_loans (subscription_id, physical_copy_id, teacher_member_id, handled_by_member_id, course_group) VALUES ($1, $2, $3, $4, '4.º B')`,
      [s.suscripcionId, copia, miembroId, encargado],
    );
  };
  return { ...s, prestar };
}

const fila = async (usuario: string, juego: string) =>
  (await ctx.pg.query(`SELECT * FROM reviews WHERE user_id = $1 AND product_id = $2`, [usuario, juego])).rows[0];

describe('CU-15 · elegibilidad (RN-06 + V6)', () => {
  it('A1: sin sesión → 401', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`);
    expect((await ctx.request.get(ruta(juego, '/mi-resena'))).status).toBe(401);
    expect((await ctx.request.post(ruta(juego, '/resenas')).send({})).status).toBe(401);
  });

  it('A2: sin compra confirmada ni uso → formulario bloqueado y publicar responde 403 con el texto del CU', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`);
    const u = await b2b.cuenta();
    await compra(u.id, juego, 'pending'); // una orden sin pagar no acredita
    const f = await formulario(juego, u);
    expect(f.status).toBe(200);
    expect(f.body).toMatchObject({ estado: 'no_elegible', respaldos: [], resena: null });
    expect(f.body.mensaje).toContain('Solo los docentes que compraron este juego');
    const p = await publicar(juego, u, { calificacion: 5, nivel_id: primaria, comentario: COMENTARIO });
    expect(p.status).toBe(403);
    expect(p.body.detail).toBe(f.body.mensaje);
  });

  it('V6: ser miembro de una escuela con el juego no alcanza; hace falta un préstamo propio', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`, 1);
    const escuela = await escuelaCon(juego);
    const docente = await b2b.miembro(escuela.institucionId);
    expect((await formulario(juego, docente)).body.estado).toBe('no_elegible');
    await escuela.prestar(docente.miembroId);
    const f = await formulario(juego, docente);
    expect(f.body.estado).toBe('puede_publicar');
    expect(f.body.respaldos).toEqual([{ tipo: 'b2b_ludoteca', institucion_id: escuela.institucionId, institucion: expect.any(String) }]);
  });

  it('juego inexistente o inactivo → 404', async () => {
    const u = await b2b.cuenta();
    expect((await formulario(randomUUID(), u)).status).toBe(404);
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`);
    await ctx.pg.query(`UPDATE products SET is_active = false WHERE id = $1`, [juego]);
    expect((await formulario(juego, u)).status).toBe(404);
  });
});

describe('CU-15 · publicar', () => {
  it('flujo principal B2C: publica, audita y aparece en la ficha; un segundo envío es 409', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`);
    const u = await b2b.cuenta();
    const orden = await compra(u.id, juego);
    const f = await formulario(juego, u);
    expect(f.body).toMatchObject({ estado: 'puede_publicar', autor: expect.any(String) });
    expect(f.body.respaldos).toEqual([{ tipo: 'b2c_order', pedido_id: orden.id, numero_pedido: orden.numero }]);
    expect(f.body.niveles.length).toBeGreaterThan(0);

    const p = await publicar(juego, u, { calificacion: 4, nivel_id: primaria, comentario: `  ${COMENTARIO}  ` });
    expect(p.status).toBe(201);
    expect(p.body.mensaje).toBe('¡Gracias por compartir tu experiencia! Tu reseña verificada ya está visible en la ficha del juego');
    const r = await fila(u.id, juego);
    expect(r).toMatchObject({
      verification_source: 'b2c_order',
      order_id: orden.id,
      institution_id: null,
      rating: 4,
      comment: COMENTARIO,
      is_institutional_badge: false,
      moderation_status: 'published',
    });
    const audit = await ctx.pg.query(`SELECT action, module, entity_type FROM audit_log WHERE entity_id = $1`, [r.id]);
    expect(audit.rows).toEqual([{ action: 'review_published', module: 'b2c', entity_type: 'reviews' }]);

    const publicas = await ctx.request.get(ruta(juego, '/resenas'));
    expect(publicas.body.datos.map((x: { id: string }) => x.id)).toEqual([r.id]);

    const otra = await publicar(juego, u, { calificacion: 5, nivel_id: primaria, comentario: COMENTARIO });
    expect(otra.status).toBe(409);
    expect((await formulario(juego, u)).body).toMatchObject({ estado: 'puede_editar', resena: { id: r.id, calificacion: 4 } });
  });

  it('A5: estrellas, nivel y comentario inválidos → 422 por campo; DNI → recordatorio RN-02; nada se guarda', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`);
    const u = await b2b.cuenta();
    await compra(u.id, juego);
    const vacio = await publicar(juego, u, { comentario: 'corto' });
    expect(vacio.status).toBe(422);
    expect(vacio.body.errores.map((e: { campo: string }) => e.campo).sort()).toEqual(['calificacion', 'comentario', 'nivel_id']);
    const dni = await publicar(juego, u, { calificacion: 5, nivel_id: primaria, comentario: 'Lo usé con el alumno de DNI 45.123.456 y le encantó.' });
    expect(dni.status).toBe(422);
    expect(dni.body.errores[0]).toEqual({
      campo: 'comentario',
      mensaje: 'Por normativa educativa y protección de menores, no incluyas nombres propios, DNI ni diagnósticos médicos de alumnos.',
    });
    expect((await publicar(juego, u, { calificacion: 5, nivel_id: randomUUID(), comentario: COMENTARIO })).status).toBe(422);
    expect(await fila(u.id, juego)).toBeUndefined();
  });

  it('RNF-02: el comentario se guarda sin etiquetas HTML', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`);
    const u = await b2b.cuenta();
    await compra(u.id, juego);
    const p = await publicar(juego, u, { calificacion: 5, nivel_id: primaria, comentario: `<script>alert(1)</script>${COMENTARIO}` });
    expect(p.status).toBe(201);
    expect((await fila(u.id, juego)).comment).toBe(`alert(1)${COMENTARIO}`);
  });

  it('con compra y uso en la escuela hay que elegir el respaldo; el de escuela solo admite niveles B2B (RN-08)', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`, 1);
    const escuela = await escuelaCon(juego);
    const docente = await b2b.miembro(escuela.institucionId);
    await escuela.prestar(docente.miembroId);
    await compra(docente.id, juego);
    expect((await formulario(juego, docente)).body.respaldos).toHaveLength(2);

    const sinElegir = await publicar(juego, docente, { calificacion: 5, nivel_id: primaria, comentario: COMENTARIO });
    expect(sinElegir.status).toBe(422);
    expect(sinElegir.body.errores[0].campo).toBe('respaldo');

    const respaldo = { tipo: 'b2b_ludoteca', institucion_id: escuela.institucionId };
    expect((await publicar(juego, docente, { calificacion: 5, nivel_id: superior, comentario: COMENTARIO, respaldo })).status).toBe(422);
    const ajena = await publicar(juego, docente, { calificacion: 5, nivel_id: primaria, comentario: COMENTARIO, respaldo: { tipo: 'b2b_ludoteca', institucion_id: randomUUID() } });
    expect(ajena.status).toBe(422);

    expect((await publicar(juego, docente, { calificacion: 5, nivel_id: primaria, comentario: COMENTARIO, respaldo })).status).toBe(201);
    expect(await fila(docente.id, juego)).toMatchObject({ verification_source: 'b2b_ludoteca', institution_id: escuela.institucionId, order_id: null });
  });

  it('A6: dos envíos simultáneos dejan una sola reseña', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`);
    const u = await b2b.cuenta();
    await compra(u.id, juego);
    const body = { calificacion: 5, nivel_id: primaria, comentario: COMENTARIO };
    const [a, b] = await Promise.all([publicar(juego, u, body), publicar(juego, u, body)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect((await ctx.pg.query(`SELECT count(*)::int AS n FROM reviews WHERE user_id = $1`, [u.id])).rows[0].n).toBe(1);
  });
});

describe('CU-15 · editar (A3) y moderada (A4)', () => {
  it('A3: edita calificación, nivel y comentario; con Aval lo pierde (V6) y avisa al Backoffice', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`, 1);
    const escuela = await escuelaCon(juego);
    const docente = await b2b.miembro(escuela.institucionId);
    await escuela.prestar(docente.miembroId);
    await publicar(juego, docente, { calificacion: 3, nivel_id: primaria, comentario: COMENTARIO });
    const r = await fila(docente.id, juego);
    await ctx.pg.query(`UPDATE reviews SET is_institutional_badge = true WHERE id = $1`, [r.id]);

    const nuevo = 'Ahora lo usamos también en 5.º grado con muy buenos resultados.';
    const e = await editar(juego, docente, { calificacion: 5, nivel_id: primaria, comentario: nuevo });
    expect(e.status).toBe(200);
    expect(e.body).toEqual({ mensaje: 'Actualizamos tu reseña.', aval_retirado: true });
    expect(await fila(docente.id, juego)).toMatchObject({ rating: 5, comment: nuevo, is_institutional_badge: false, verification_source: 'b2b_ludoteca', moderation_status: 'published' });
    const audit = await ctx.pg.query(`SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY created_at`, [r.id]);
    expect(audit.rows.map((x) => x.action)).toEqual(['review_published', 'review_updated']);
    const aviso = await ctx.pg.query(`SELECT count(*)::int AS n FROM outbox_emails WHERE template = 'resena_aval_a_revisar' AND recipient = $1`, [admin.email]);
    expect(aviso.rows[0].n).toBe(1);
  });

  it('A3: una reseña reportada (flagged) se puede editar y sigue reportada', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`);
    const u = await b2b.cuenta();
    await compra(u.id, juego);
    await publicar(juego, u, { calificacion: 3, nivel_id: primaria, comentario: COMENTARIO });
    await ctx.pg.query(`UPDATE reviews SET moderation_status = 'flagged' WHERE user_id = $1`, [u.id]);
    const e = await editar(juego, u, { calificacion: 4, nivel_id: superior, comentario: COMENTARIO });
    expect(e.status).toBe(200);
    expect(e.body.aval_retirado).toBe(false);
    expect(await fila(u.id, juego)).toMatchObject({ moderation_status: 'flagged', level_applied_id: superior });
  });

  it('A4: reseña ocultada → no se puede editar ni volver a publicar', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`);
    const u = await b2b.cuenta();
    await compra(u.id, juego);
    await publicar(juego, u, { calificacion: 3, nivel_id: primaria, comentario: COMENTARIO });
    await ctx.pg.query(`UPDATE reviews SET moderation_status = 'hidden' WHERE user_id = $1`, [u.id]);
    const texto = 'Tu reseña para este producto fue moderada por el equipo de Acalud y no puede volver a publicarse.';
    expect((await formulario(juego, u)).body).toMatchObject({ estado: 'moderada', mensaje: texto });
    const p = await publicar(juego, u, { calificacion: 5, nivel_id: primaria, comentario: COMENTARIO });
    expect(p.status).toBe(409);
    expect(p.body.detail).toBe(texto);
    expect((await editar(juego, u, { calificacion: 5, nivel_id: primaria, comentario: COMENTARIO })).status).toBe(409);
  });

  it('editar sin reseña previa → 404', async () => {
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 6)}`);
    const u = await b2b.cuenta();
    expect((await editar(juego, u, { calificacion: 5, nivel_id: primaria, comentario: COMENTARIO })).status).toBe(404);
  });
});
