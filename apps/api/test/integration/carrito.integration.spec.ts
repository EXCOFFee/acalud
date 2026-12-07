import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-10 (v2) · Agregar Producto al Carrito (c/ desc. por volumen) — app real + PostgreSQL real.
const PW = 'Correcta-bateria-caballo-grapa9';
const JA = 'a0000000-0000-4000-8000-00000000000a'; // activo, volumen 5 → 10 %, stock 100, con editorial
const JB = 'b0000000-0000-4000-8000-00000000000b'; // activo, stock 2, sin regla de volumen
const JC = 'c0000000-0000-4000-8000-00000000000c'; // inactivo
const JD = 'd0000000-0000-4000-8000-00000000000d'; // activo, stock 0
const JE = 'e0000000-0000-4000-8000-00000000000e'; // activo, de editorial inactiva
const A6 = 'Ingresá una cantidad válida mayor o igual a 1.';

let ctx: CtxApp;

beforeAll(async () => {
  ctx = await levantarApp();
  const ed = await ctx.pg.query<{ id: string }>(
    `INSERT INTO editorial_partners (name, slug, is_active) VALUES ('Editorial Carrito', 'editorial-carrito', true), ('Editorial Cerrada', 'editorial-cerrada', false) RETURNING id`,
  );
  await ctx.pg.query(
    `INSERT INTO products (id, name, price, stock, is_active, image_url, editorial_partner_id) VALUES
       ($1,'Carrito Juego A',10000,100,true,'https://img.test/a.png',$6),
       ($2,'Carrito Juego B',5000,2,true,NULL,NULL),
       ($3,'Carrito Juego C',3000,50,false,NULL,NULL),
       ($4,'Carrito Juego D',3000,0,true,NULL,NULL),
       ($5,'Carrito Juego E',3000,10,true,NULL,$7)`,
    [JA, JB, JC, JD, JE, ed.rows[0]!.id, ed.rows[1]!.id],
  );
  await ctx.pg.query(
    `UPDATE products SET wholesale_threshold = 5, wholesale_discount_percent = 10 WHERE id = $1`,
    [JA],
  );
});

afterAll(async () => {
  await ctx?.detener();
});

/** Registra una cuenta nueva y devuelve su token de sesión (Bearer). */
async function sesion(): Promise<string> {
  const email = `${randomUUID()}@escuela.edu.ar`;
  await ctx.request
    .post('/api/v1/auth/registro')
    .send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'N A', acepta_terminos: true });
  const r = await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW });
  return r.body.token as string;
}

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const agregar = (t: string, producto_id: string, cantidad: unknown) =>
  ctx.request.post('/api/v1/carrito/lineas').set(bearer(t)).send({ producto_id, cantidad });
const fijar = (t: string, id: string, cantidad: unknown) =>
  ctx.request.put(`/api/v1/carrito/lineas/${id}`).set(bearer(t)).send({ cantidad });
const ver = (t: string) => ctx.request.get('/api/v1/carrito').set(bearer(t));
const linea = (body: { lineas: { juego_id: string }[] }, id: string) =>
  body.lineas.find((l) => l.juego_id === id) as Record<string, unknown> | undefined;

describe('CU-10 · autenticación', () => {
  it('sin sesión: ver, agregar, fijar, quitar y fusionar responden 401', async () => {
    expect((await ctx.request.get('/api/v1/carrito')).status).toBe(401);
    expect((await ctx.request.post('/api/v1/carrito/lineas').send({ producto_id: JA, cantidad: 1 })).status).toBe(401);
    expect((await ctx.request.put(`/api/v1/carrito/lineas/${JA}`).send({ cantidad: 1 })).status).toBe(401);
    expect((await ctx.request.delete(`/api/v1/carrito/lineas/${JA}`)).status).toBe(401);
    expect((await ctx.request.post('/api/v1/carrito/fusionar').send({ lineas: [] })).status).toBe(401);
  });
});

describe('CU-10 · flujo principal (pasos 1–9)', () => {
  it('crea el carrito, agrega la línea y muestra imagen, editorial y el aviso de volumen', async () => {
    const t = await sesion();
    const r = await agregar(t, JA, 1);
    expect(r.status).toBe(200);
    expect(linea(r.body, JA)).toMatchObject({
      nombre: 'Carrito Juego A',
      imagen_url: 'https://img.test/a.png',
      editorial: 'Editorial Carrito',
      cantidad: 1,
      precio_lista: 10000,
      descuento_pct: 0,
      subtotal_bruto: 10000,
      subtotal: 10000,
      ahorro: 0,
      stock_disponible: 100,
      disponible: true,
      umbral_volumen: 5,
      descuento_volumen_pct: 10,
      unidades_para_descuento: 4,
      aviso_volumen: 'Agregá 4 unidades más de este juego para obtener 10% de descuento por volumen',
    });
    expect(r.body).toMatchObject({ subtotal: 10000, descuento_total: 0, total: 10000, cantidad_items: 1 });
  });

  it('paso 5: agregar SUMA a lo que había; al llegar justo al umbral aplica el descuento (A5)', async () => {
    const t = await sesion();
    await agregar(t, JA, 2);
    const r = await agregar(t, JA, 3);
    expect(linea(r.body, JA)).toMatchObject({
      cantidad: 5,
      descuento_pct: 10,
      precio_unitario: 9000,
      subtotal_bruto: 50000,
      subtotal: 45000,
      ahorro: 5000,
      unidades_para_descuento: null,
      aviso_volumen: null,
    });
    expect(r.body).toMatchObject({ subtotal: 50000, descuento_total: 5000, ahorro_total: 5000, total: 45000, cantidad_items: 5 });
  });

  it('RN-07: un mismo carrito junta juegos propios y de editoriales; RN-10.3: no descuenta stock', async () => {
    const t = await sesion();
    await agregar(t, JA, 1);
    const r = await agregar(t, JB, 1);
    expect(r.body.lineas.map((l: { juego_id: string }) => l.juego_id)).toEqual([JA, JB]);
    const stock = await ctx.pg.query<{ stock: number }>(`SELECT stock FROM products WHERE id = $1`, [JB]);
    expect(stock.rows[0]!.stock).toBe(2);
  });

  it('las operaciones concurrentes de la misma cuenta no pierden unidades (RNF-03)', async () => {
    const t = await sesion();
    await Promise.all(Array.from({ length: 5 }, () => agregar(t, JA, 1)));
    expect(linea((await ver(t)).body, JA)?.cantidad).toBe(5);
  });

  it('cada cuenta ve solo su carrito', async () => {
    const t1 = await sesion();
    const t2 = await sesion();
    await agregar(t1, JA, 2);
    expect((await ver(t2)).body.lineas).toEqual([]);
  });
});

describe('CU-10 · A2, A3 y A6', () => {
  it('A2: si la suma supera el stock → 409 con el texto del CU y el carrito queda igual', async () => {
    const t = await sesion();
    await agregar(t, JB, 2);
    const r = await agregar(t, JB, 1);
    expect(r.status).toBe(409);
    expect(r.body.type).toBe('urn:acalud:problema:stock-insuficiente');
    expect(r.body.detail).toBe(
      "Solo contamos con 2 unidad(es) disponibles para compra online de 'Carrito Juego B' (ya tenés 2 en tu carrito).",
    );
    expect(r.body.stock).toEqual({ disponible: 2, en_carrito: 2 });
    expect(linea((await ver(t)).body, JB)?.cantidad).toBe(2);
  });

  it('A3: desactivado, sin stock o de editorial inactiva → 409 "se quedó sin stock"; inexistente → 404', async () => {
    const t = await sesion();
    for (const [id, nombre] of [[JC, 'Carrito Juego C'], [JD, 'Carrito Juego D'], [JE, 'Carrito Juego E']] as const) {
      const r = await agregar(t, id, 1);
      expect(r.status).toBe(409);
      expect(r.body.type).toBe('urn:acalud:problema:sin-stock');
      expect(r.body.detail).toBe(`Lo sentimos, '${nombre}' se quedó sin stock en este momento`);
    }
    expect((await agregar(t, randomUUID(), 1)).status).toBe(404);
    expect((await ver(t)).body.lineas).toEqual([]);
  });

  it('A6: cantidad cero, negativa, decimal o no numérica → 422 con el texto del CU', async () => {
    const t = await sesion();
    for (const cantidad of [0, -1, 1.5, 'dos', null]) {
      const r = await agregar(t, JA, cantidad);
      expect(r.status).toBe(422);
      expect(r.body.detail).toContain(A6);
    }
    expect((await agregar(t, 'no-es-uuid', 1)).status).toBe(422);
  });
});

describe('CU-10 · A4 (modificar y eliminar)', () => {
  it('fijar reemplaza la cantidad y recalcula si se pierde el descuento', async () => {
    const t = await sesion();
    await agregar(t, JA, 5);
    const r = await fijar(t, JA, 4);
    expect(r.status).toBe(200);
    expect(linea(r.body, JA)).toMatchObject({
      cantidad: 4,
      descuento_pct: 0,
      aviso_volumen: 'Agregá 1 unidad más de este juego para obtener 10% de descuento por volumen',
    });
  });

  it('fijar por encima del stock → 409; fijar en 0 quita la línea; DELETE quita y es idempotente', async () => {
    const t = await sesion();
    await agregar(t, JB, 1);
    const excede = await fijar(t, JB, 3);
    expect(excede.status).toBe(409);
    expect(excede.body.stock).toEqual({ disponible: 2, en_carrito: 1 });
    expect((await fijar(t, JB, 0)).body.lineas).toEqual([]);
    await agregar(t, JA, 1);
    expect((await ctx.request.delete(`/api/v1/carrito/lineas/${JA}`).set(bearer(t))).body.lineas).toEqual([]);
    expect((await ctx.request.delete(`/api/v1/carrito/lineas/${JA}`).set(bearer(t))).status).toBe(200);
    expect((await fijar(t, 'no-es-uuid', 1)).status).toBe(404);
  });

  it('actualiza carts.updated_at al operar', async () => {
    const t = await sesion();
    await agregar(t, JA, 1);
    const antes = await ctx.pg.query<{ u: Date; id: string }>(
      `SELECT c.updated_at AS u, c.id FROM carts c JOIN cart_items ci ON ci.cart_id = c.id
        WHERE ci.product_id = $1 ORDER BY c.updated_at DESC LIMIT 1`,
      [JA],
    );
    await ctx.pg.query(`UPDATE carts SET updated_at = now() - interval '1 day' WHERE id = $1`, [antes.rows[0]!.id]);
    await fijar(t, JA, 2);
    const despues = await ctx.pg.query<{ reciente: boolean }>(
      `SELECT updated_at > now() - interval '1 minute' AS reciente FROM carts WHERE id = $1`,
      [antes.rows[0]!.id],
    );
    expect(despues.rows[0]!.reciente).toBe(true);
  });

  it('si el stock baja por debajo de lo que hay en el carrito, la línea queda no disponible', async () => {
    const t = await sesion();
    const id = randomUUID();
    await ctx.pg.query(`INSERT INTO products (id, name, price, stock, is_active) VALUES ($1, 'Juego que se agota', 1000, 5, true)`, [id]);
    await agregar(t, id, 4);
    await ctx.pg.query(`UPDATE products SET stock = 3 WHERE id = $1`, [id]);
    expect(linea((await ver(t)).body, id)).toMatchObject({ cantidad: 4, stock_disponible: 3, disponible: false });
  });

  it('V45/V93: el parámetro contexto se ignora y no hay carrito institucional', async () => {
    const t = await sesion();
    const r = await ctx.request
      .put(`/api/v1/carrito/lineas/${JA}?contexto=${randomUUID()}`)
      .set(bearer(t))
      .send({ cantidad: 1 });
    expect(r.status).toBe(200);
    expect(r.body.contexto).toBeUndefined();
  });
});

describe('CU-10 · A1 (visitante anónimo, V44)', () => {
  const cotizar = (body: object) => ctx.request.post('/api/v1/carrito/cotizar').send(body);

  it('cotiza sin sesión y sin guardar nada: junta repetidos, omite inexistentes y marca lo no disponible', async () => {
    const carritos = async () => (await ctx.pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM carts`)).rows[0]!.n;
    const antes = await carritos();
    const r = await cotizar({
      lineas: [
        { producto_id: JA, cantidad: 3 },
        { producto_id: JA, cantidad: 2 },
        { producto_id: JC, cantidad: 1 },
        { producto_id: randomUUID(), cantidad: 1 },
      ],
    });
    expect(r.status).toBe(200);
    expect(linea(r.body, JA)).toMatchObject({ cantidad: 5, descuento_pct: 10, subtotal: 45000 });
    expect(linea(r.body, JC)).toMatchObject({ disponible: false });
    expect(r.body.lineas).toHaveLength(2);
    expect(await carritos()).toBe(antes);
  });

  it('valida la operación igual que con sesión (A2, A3) y la aplica en la respuesta', async () => {
    const suma = await cotizar({ lineas: [{ producto_id: JB, cantidad: 1 }], operacion: { tipo: 'agregar', producto_id: JB, cantidad: 1 } });
    expect(linea(suma.body, JB)?.cantidad).toBe(2);
    const excede = await cotizar({ lineas: [{ producto_id: JB, cantidad: 2 }], operacion: { tipo: 'agregar', producto_id: JB, cantidad: 1 } });
    expect(excede.status).toBe(409);
    expect(excede.body.stock).toEqual({ disponible: 2, en_carrito: 2 });
    const agotado = await cotizar({ lineas: [], operacion: { tipo: 'agregar', producto_id: JD, cantidad: 1 } });
    expect(agotado.status).toBe(409);
    const quita = await cotizar({ lineas: [{ producto_id: JB, cantidad: 2 }], operacion: { tipo: 'fijar', producto_id: JB, cantidad: 0 } });
    expect(quita.body.lineas).toEqual([]);
    const invalido = await cotizar({ lineas: [], operacion: { tipo: 'agregar', producto_id: JA, cantidad: 0 } });
    expect(invalido.status).toBe(422);
  });

  it('fusionar suma al carrito de la cuenta con tope en el stock y descarta lo no disponible', async () => {
    const t = await sesion();
    await agregar(t, JB, 1);
    await agregar(t, JA, 2);
    const r = await ctx.request
      .post('/api/v1/carrito/fusionar')
      .set(bearer(t))
      .send({
        lineas: [
          { producto_id: JB, cantidad: 5 },
          { producto_id: JA, cantidad: 3 },
          { producto_id: JC, cantidad: 1 },
          { producto_id: JD, cantidad: 1 },
          { producto_id: randomUUID(), cantidad: 1 },
        ],
      });
    expect(r.status).toBe(200);
    expect(linea(r.body, JB)?.cantidad).toBe(2);
    expect(linea(r.body, JA)).toMatchObject({ cantidad: 5, descuento_pct: 10 });
    expect(r.body.lineas).toHaveLength(2);
  });
});
