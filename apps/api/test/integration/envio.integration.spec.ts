import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-11 · Calcular Costo de Envío — contra la app real + PostgreSQL real (Testcontainers).
describe('CU-11 · Calcular costo de envío (tabla local)', () => {
  let ctx: CtxApp;
  let productoConPesoId: string;
  let productoSinPesoId: string;

  beforeAll(async () => {
    process.env.SHIPPING_ADAPTER = 'tabla'; // TarifaLocalFakeAdapter (default de la factory)
    ctx = await levantarApp();

    const conPeso = await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, price, stock, is_active, weight_grams)
       VALUES ('Producto Con Peso Test', 1000, 50, true, 800) RETURNING id`,
    );
    productoConPesoId = conPeso.rows[0]!.id;

    const sinPeso = await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, price, stock, is_active) VALUES ('Producto Sin Peso Test', 1000, 50, true) RETURNING id`,
    );
    productoSinPesoId = sinPeso.rows[0]!.id;
  });

  afterAll(async () => {
    await ctx?.detener();
  });

  const calcular = (body: object) => ctx.request.post('/api/v1/shipping/calculate').send(body);

  it('flujo principal (A8: sin sesión): devuelve ambas modalidades con costo, plazo y nombre', async () => {
    const res = await calcular({
      codigo_postal: '1900',
      items: [{ product_id: productoConPesoId, quantity: 2 }],
    });
    expect(res.status).toBe(200);
    expect(res.body.opciones).toHaveLength(2);
    const modalidades = res.body.opciones.map((o: { modalidad: string }) => o.modalidad).sort();
    expect(modalidades).toEqual(['branch_pickup', 'home_delivery']);
    for (const opcion of res.body.opciones) {
      expect(opcion.nombre_servicio).toEqual(expect.any(String));
      expect(opcion.costo).toBeGreaterThan(0);
      expect(opcion.plazo_estimado_dias).toBeGreaterThan(0);
      // Tabla local: sin proveedor externo detrás, sin tracking (mismo criterio que CU-13).
      expect(opcion.tracking_disponible).toBe(false);
    }
    // A7: ordenadas de menor a mayor costo.
    expect(res.body.opciones[0].costo).toBeLessThanOrEqual(res.body.opciones[1].costo);
  });

  it('A5: producto sin weight_grams no bloquea la cotización (usa un peso predeterminado)', async () => {
    const res = await calcular({
      codigo_postal: '1900',
      items: [{ product_id: productoSinPesoId, quantity: 1 }],
    });
    expect(res.status).toBe(200);
    expect(res.body.opciones).toHaveLength(2);
  });

  it('a mayor peso total, mayor costo cotizado', async () => {
    const liviano = await calcular({
      codigo_postal: '1900',
      items: [{ product_id: productoConPesoId, quantity: 1 }],
    });
    const pesado = await calcular({
      codigo_postal: '1900',
      items: [{ product_id: productoConPesoId, quantity: 20 }],
    });
    expect(pesado.body.opciones[0].costo).toBeGreaterThan(liviano.body.opciones[0].costo);
  });

  it('A1 / V47: acepta 4 dígitos, letra + 4 dígitos y CPA de 8; rechaza el resto con el texto del CU', async () => {
    for (const codigo_postal of ['1856', 'C1425', 'b1856abc']) {
      const ok = await calcular({ codigo_postal, items: [{ product_id: productoConPesoId, quantity: 1 }] });
      expect(ok.status).toBe(200);
    }
    for (const codigo_postal of ['ABCDE', '185', '', 'B1856AB']) {
      const res = await calcular({ codigo_postal, items: [{ product_id: productoConPesoId, quantity: 1 }] });
      expect(res.status).toBe(422);
      expect(res.body.detail).toContain('Ingresá un código postal argentino válido (ej.: 1856 o C1425).');
    }
  });

  it('A6: más de 25 kg se fracciona en bultos y cuesta más que uno solo', async () => {
    const uno = await calcular({ codigo_postal: '1900', items: [{ product_id: productoConPesoId, quantity: 1 }] });
    const muchos = await calcular({ codigo_postal: '1900', items: [{ product_id: productoConPesoId, quantity: 70 }] }); // 56 kg
    expect(uno.body.opciones.every((o: { bultos: number }) => o.bultos === 1)).toBe(true);
    expect(muchos.body.opciones.every((o: { bultos: number }) => o.bultos === 3)).toBe(true);
    expect(muchos.body.opciones[0].costo).toBeGreaterThan(uno.body.opciones[0].costo);
  });

  it('A4: sin ítems responde 422', async () => {
    const res = await calcular({ codigo_postal: '1900', items: [] });
    expect(res.status).toBe(422);
  });

  it('A3: un juego inexistente, desactivado o de editorial inactiva → 422 "actualizá el carrito"', async () => {
    const baja = await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, price, stock, is_active, weight_grams) VALUES ('Envio Inactivo', 1000, 5, false, 500) RETURNING id`,
    );
    const editorial = await ctx.pg.query<{ id: string }>(
      `INSERT INTO editorial_partners (name, slug, is_active) VALUES ('Envio Editorial Inactiva', 'envio-editorial-inactiva', false) RETURNING id`,
    );
    const deEditorial = await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, price, stock, is_active, weight_grams, editorial_partner_id) VALUES ('Envio De Editorial', 1000, 5, true, 500, $1) RETURNING id`,
      [editorial.rows[0]!.id],
    );
    for (const id of [randomUUID(), baja.rows[0]!.id, deEditorial.rows[0]!.id]) {
      const res = await calcular({ codigo_postal: '1900', items: [{ product_id: productoConPesoId, quantity: 1 }, { product_id: id, quantity: 1 }] });
      expect(res.status).toBe(422);
      expect(res.body.detail).toContain('Actualizá el carrito');
    }
  });

  it('RN-11.2: cotizar no escribe nada en la base (solo lectura)', async () => {
    const antes = await ctx.pg.query<{ n: number }>(`SELECT (SELECT count(*) FROM carts) + (SELECT count(*) FROM orders) AS n`);
    await calcular({ codigo_postal: '1900', items: [{ product_id: productoConPesoId, quantity: 1 }] });
    const despues = await ctx.pg.query<{ n: number }>(`SELECT (SELECT count(*) FROM carts) + (SELECT count(*) FROM orders) AS n`);
    expect(despues.rows[0]!.n).toEqual(antes.rows[0]!.n);
  });
});

describe('CU-11 · Calcular costo de envío (MiCorreo)', () => {
  let ctx: CtxApp;
  let productoId: string;

  beforeAll(async () => {
    process.env.SHIPPING_ADAPTER = 'micorreo';
    ctx = await levantarApp();
    const r = await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, price, stock, is_active, weight_grams)
       VALUES ('Producto MiCorreo Test', 1000, 50, true, 500) RETURNING id`,
    );
    productoId = r.rows[0]!.id;
  });

  afterAll(async () => {
    await ctx?.detener();
  });

  it('con MiCorreo, ambas opciones quedan marcadas con tracking disponible', async () => {
    const res = await ctx.request
      .post('/api/v1/shipping/calculate')
      .send({ codigo_postal: '1900', items: [{ product_id: productoId, quantity: 1 }] });
    expect(res.status).toBe(200);
    expect(res.body.opciones.every((o: { tracking_disponible: boolean }) => o.tracking_disponible)).toBe(true);
  });
});
