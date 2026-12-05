import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, type Cuenta, escenariosB2B } from './helpers/b2b';

// CU-09 (v2) · Gestionar Favoritos — contra la app real y PostgreSQL real.
const NO_DISPONIBLE = 'Este elemento ya no se encuentra disponible en el catálogo.';
let ctx: CtxApp;
let b2b: ReturnType<typeof escenariosB2B>;
let ana: Cuenta;
let beto: Cuenta;
const ids = {} as Record<'juego' | 'otro' | 'baja' | 'huerfano' | 'edit' | 'editBaja', string>;
let recursoId: string;

const guardar = (token: string | null, body: Record<string, unknown>) => {
  const r = ctx.request.post('/api/v1/favorites').send(body);
  return token === null ? r : r.set(bearer(token));
};
const listar = (token: string) => ctx.request.get('/api/v1/favorites').set(bearer(token));
const quitar = (token: string, id: string) => ctx.request.delete(`/api/v1/favorites/${id}`).set(bearer(token));
const insertar = async (sql: string, params: unknown[]) => (await ctx.pg.query<{ id: string }>(`${sql} RETURNING id`, params)).rows[0]!.id;

beforeAll(async () => {
  ctx = await levantarApp();
  b2b = escenariosB2B(ctx);
  ana = await b2b.cuenta();
  beto = await b2b.cuenta();
  ids.edit = await insertar(`INSERT INTO editorial_partners (name, slug, is_active, is_own_brand, logo_url) VALUES ('Editorial Fav', 'editorial-fav', true, false, 'https://logo.test/fav.png')`, []);
  ids.editBaja = await insertar(`INSERT INTO editorial_partners (name, slug, is_active) VALUES ('Editorial Baja', 'editorial-baja-fav', false)`, []);
  const juego = (nombre: string, extra = '', editorial: string | null = ids.edit) =>
    insertar(`INSERT INTO products (name, price, stock, is_active, image_url, editorial_partner_id) VALUES ($1, 12000, 5, ${extra || 'true'}, 'https://img.test/x.png', $2)`, [nombre, editorial]);
  ids.juego = await juego('Juego Favorito');
  ids.otro = await juego('Otro Juego');
  ids.baja = await juego('Juego de Baja', 'false');
  ids.huerfano = await juego('Juego de Editorial Inactiva', '', ids.editBaja);
  recursoId = await insertar(`INSERT INTO resources (product_id, title, is_licensed, type, url) VALUES ($1, 'Recurso', false, 'pdf', 'r/x')`, [ids.juego]);
});

afterAll(async () => {
  await ctx?.detener();
});

describe('CU-09 · guardar (pasos 1–7, A1, A3, A4)', () => {
  it('A1: sin sesión no se guarda ni se lista (401)', async () => {
    expect((await guardar(null, { producto_id: ids.juego })).status).toBe(401);
    expect((await ctx.request.get('/api/v1/favorites')).status).toBe(401);
    expect((await ctx.request.delete(`/api/v1/favorites/${randomUUID()}`)).status).toBe(401);
  });

  it('RN-09.2: exactamente un destino; los recursos ya no se aceptan', async () => {
    expect((await guardar(ana.token, {})).status).toBe(422);
    expect((await guardar(ana.token, { producto_id: ids.juego, editorial_id: ids.edit })).status).toBe(422);
    expect((await guardar(ana.token, { recurso_id: recursoId })).status).toBe(422);
    expect((await guardar(ana.token, { producto_id: 'no-es-uuid' })).status).toBe(422);
  });

  it('paso 6: guarda un juego (201) y una editorial (201), cada uno con su destino en NULL el otro', async () => {
    const j = await guardar(ana.token, { producto_id: ids.juego });
    expect(j.status).toBe(201);
    expect(j.body).toMatchObject({ producto_id: ids.juego, editorial_id: null });
    const e = await guardar(ana.token, { editorial_id: ids.edit });
    expect(e.status).toBe(201);
    expect(e.body).toMatchObject({ producto_id: null, editorial_id: ids.edit });
    const fila = (await ctx.pg.query(`SELECT user_id, product_id, editorial_partner_id, resource_id FROM favorites WHERE id = $1`, [j.body.id])).rows[0];
    expect(fila).toEqual({ user_id: ana.id, product_id: ids.juego, editorial_partner_id: null, resource_id: null });
  });

  it('A3: guardar lo ya guardado es idempotente (200, mismo id, una sola fila)', async () => {
    const primero = await guardar(ana.token, { producto_id: ids.otro });
    const segundo = await guardar(ana.token, { producto_id: ids.otro });
    expect(primero.status).toBe(201);
    expect(segundo.status).toBe(200);
    expect(segundo.body.id).toBe(primero.body.id);
    const doble = await guardar(ana.token, { editorial_id: ids.edit });
    expect(doble.status).toBe(200);
    expect((await ctx.pg.query(`SELECT count(*)::int AS n FROM favorites WHERE user_id = $1`, [ana.id])).rows[0].n).toBe(3);
  });

  it('A4: inexistente, desactivado o de editorial inactiva → 404 con el texto del CU y sin guardar nada', async () => {
    for (const body of [{ producto_id: randomUUID() }, { producto_id: ids.baja }, { producto_id: ids.huerfano }, { editorial_id: ids.editBaja }, { editorial_id: randomUUID() }]) {
      const r = await guardar(beto.token, body);
      expect(r.status).toBe(404);
      expect(r.body.detail).toBe(NO_DISPONIBLE);
    }
    expect((await listar(beto.token)).body).toEqual([]);
  });
});

describe('CU-09 · Mis Favoritos (paso 8, A4, A5, RN-09.4, RN-09.5)', () => {
  it('más recientes primero, con los datos de cada pestaña', async () => {
    const r = await listar(ana.token);
    expect(r.status).toBe(200);
    expect(r.body.map((f: { item_id: string }) => f.item_id)).toEqual([ids.otro, ids.edit, ids.juego]);
    const juego = r.body.find((f: { item_id: string }) => f.item_id === ids.juego);
    expect(juego).toMatchObject({
      tipo: 'product',
      titulo: 'Juego Favorito',
      disponible: true,
      imagen_url: 'https://img.test/x.png',
      editorial: 'Editorial Fav',
      precio: 12000,
      stock: 5,
      propia: null,
      juegos_activos: null,
      slug: null,
    });
    const editorial = r.body.find((f: { item_id: string }) => f.item_id === ids.edit);
    expect(editorial).toMatchObject({
      tipo: 'editorial_partner',
      titulo: 'Editorial Fav',
      slug: 'editorial-fav',
      disponible: true,
      imagen_url: 'https://logo.test/fav.png',
      propia: false,
      juegos_activos: 2,
      precio: null,
      stock: null,
    });
  });

  it('RN-09.5: el precio y el stock se leen en vivo, sin copias', async () => {
    await ctx.pg.query(`UPDATE products SET price = 15500, stock = 0 WHERE id = $1`, [ids.juego]);
    const f = (await listar(ana.token)).body.find((x: { item_id: string }) => x.item_id === ids.juego);
    expect(f).toMatchObject({ precio: 15500, stock: 0, disponible: true });
  });

  it('A4: lo desactivado después aparece como no disponible y se puede quitar', async () => {
    await ctx.pg.query(`UPDATE products SET is_active = false WHERE id = $1`, [ids.otro]);
    const r = (await listar(ana.token)).body;
    expect(r.find((x: { item_id: string }) => x.item_id === ids.otro).disponible).toBe(false);
    await ctx.pg.query(`UPDATE editorial_partners SET is_active = false WHERE id = $1`, [ids.edit]);
    const despues = (await listar(ana.token)).body;
    expect(despues.find((x: { item_id: string }) => x.item_id === ids.edit).disponible).toBe(false);
    // Con la editorial inactiva, sus juegos tampoco se muestran en la tienda (coherente con CU-07).
    expect(despues.find((x: { item_id: string }) => x.item_id === ids.juego).disponible).toBe(false);
    const id = despues.find((x: { item_id: string }) => x.item_id === ids.otro).id;
    expect((await quitar(ana.token, id)).status).toBe(204);
    await ctx.pg.query(`UPDATE editorial_partners SET is_active = true WHERE id = $1`, [ids.edit]);
    await ctx.pg.query(`UPDATE products SET is_active = true WHERE id = $1`, [ids.otro]);
  });

  it('A5 / RN-09.4: cada usuario ve solo lo suyo; quien no guardó nada recibe lista vacía', async () => {
    expect((await listar(beto.token)).body).toEqual([]);
    await guardar(beto.token, { producto_id: ids.juego });
    const deBeto = (await listar(beto.token)).body as { id: string }[];
    expect(deBeto).toHaveLength(1);
    expect(((await listar(ana.token)).body as { id: string }[]).some((f) => f.id === deBeto[0]!.id)).toBe(false);
  });
});

describe('CU-09 · quitar (A2)', () => {
  it('quita un favorito propio (204) y vuelve a poder guardarlo', async () => {
    const creado = await guardar(ana.token, { producto_id: ids.otro });
    expect((await quitar(ana.token, creado.body.id)).status).toBe(204);
    expect((await ctx.pg.query(`SELECT 1 FROM favorites WHERE id = $1`, [creado.body.id])).rowCount).toBe(0);
    expect((await guardar(ana.token, { producto_id: ids.otro })).status).toBe(201);
  });

  it('un favorito ajeno, inexistente o con id mal formado → 404 y el ajeno sigue existiendo', async () => {
    const deBeto = (await listar(beto.token)).body[0].id as string;
    expect((await quitar(ana.token, deBeto)).status).toBe(404);
    expect((await ctx.pg.query(`SELECT 1 FROM favorites WHERE id = $1`, [deBeto])).rowCount).toBe(1);
    expect((await quitar(ana.token, randomUUID())).status).toBe(404);
    expect((await quitar(ana.token, 'no-es-uuid')).status).toBe(404);
  });
});

describe('CU-09 · reglas de la base (migración 0047)', () => {
  const insertarFila = (columnas: string, valores: unknown[]) =>
    ctx.pg.query(`INSERT INTO favorites (user_id, ${columnas}) VALUES ($1, ${valores.map((_, i) => `$${i + 2}`).join(', ')})`, [ana.id, ...valores]);

  it('RN-09.2: chk_favorites_xor_target rechaza dos destinos, ninguno o un recurso', async () => {
    await expect(insertarFila('product_id, editorial_partner_id', [ids.baja, ids.edit])).rejects.toMatchObject({ constraint: 'chk_favorites_xor_target' });
    await expect(ctx.pg.query(`INSERT INTO favorites (user_id) VALUES ($1)`, [ana.id])).rejects.toMatchObject({ constraint: 'chk_favorites_xor_target' });
    await expect(insertarFila('resource_id', [recursoId])).rejects.toMatchObject({ constraint: 'chk_favorites_xor_target' });
  });

  it('RN-09.3: los índices únicos por usuario existen con los nombres del CU', async () => {
    const r = await ctx.pg.query<{ indexname: string }>(`SELECT indexname FROM pg_indexes WHERE tablename = 'favorites'`);
    expect(r.rows.map((x) => x.indexname)).toEqual(expect.arrayContaining(['ux_favorites_user_product', 'ux_favorites_user_editorial', 'idx_favorites_user_created']));
    await expect(insertarFila('product_id', [ids.juego])).rejects.toMatchObject({ constraint: 'ux_favorites_user_product' });
  });
});
