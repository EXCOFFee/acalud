import { randomUUID } from 'node:crypto';
import pdfParse from 'pdf-parse';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-13 v2 · Ver Historial de Compras (solo B2C). Cubre filtros, A5 (rango inválido), propiedad (RN-13.1),
// importes congelados (RN-13.3), reseña/producto dado de baja (A6), comprobante firmado (RNF-02) y PDF (A4).
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);

describe('CU-13 · GET /pedidos (historial del comprador)', () => {
  let ctx: CtxApp;
  const PW = 'Correcta-bateria-caballo-grapa9';
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    process.env.ACALUD_CBU = '0000003100000000000001';
    process.env.ACALUD_PUNTO_RETIRO = 'Av. Corrientes 1234, CABA';
    process.env.ACALUD_RAZON_SOCIAL = 'Acalud SRL';
    ctx = await levantarApp();
  });
  afterAll(async () => {
    await ctx?.detener();
  });

  async function juego(nombre: string, precio = 1000): Promise<string> {
    const r = await ctx.pg.query(`INSERT INTO products (name, price, stock, is_active) VALUES ($1, $2, 100, true) RETURNING id`, [nombre, precio]);
    return r.rows[0].id as string;
  }

  async function usuario(): Promise<{ token: string; id: string }> {
    const email = `${randomUUID()}@comprador.test`;
    await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'N A', acepta_terminos: true });
    const login = await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW });
    const id = (await ctx.pg.query(`SELECT id FROM users WHERE email = $1`, [email])).rows[0].id as string;
    return { token: login.body.token as string, id };
  }

  /** Compra por transferencia + retiro (sin correo ni pasarela). */
  async function comprar(token: string, juegoId: string, cantidad = 1): Promise<string> {
    await ctx.request.post('/api/v1/carrito/lineas').set(bearer(token)).send({ producto_id: juegoId, cantidad });
    const total = (await ctx.request.get('/api/v1/carrito').set(bearer(token))).body.total as number;
    const res = await ctx.request
      .post('/api/v1/checkout')
      .set(bearer(token))
      .send({ medio_pago: 'bank_transfer', modalidad_envio: 'acalud_pickup', total_esperado: total });
    expect(res.status).toBe(201);
    return res.body.pedido_id as string;
  }

  it('sin sesión responde 401', async () => {
    expect((await ctx.request.get('/api/v1/pedidos')).status).toBe(401);
  });

  it('lista solo las compras propias, con medio de pago, cantidad de productos y comprobante', async () => {
    const a = await usuario();
    const b = await usuario();
    const j = await juego('Juego Lista Test');
    const propio = await comprar(a.token, j, 3);
    await comprar(b.token, j, 1);

    const res = await ctx.request.get('/api/v1/pedidos?limite=100').set(bearer(a.token));
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({
      id: propio,
      estado: 'pending',
      medio_pago: 'bank_transfer',
      cantidad_productos: 3,
      comprobante_cargado: false,
    });
    expect(res.body.items[0]).not.toHaveProperty('order_type');
    expect(res.body.total_items).toBe(1);
  });

  it('A2 · sin compras devuelve lista vacía', async () => {
    const { token } = await usuario();
    const res = await ctx.request.get('/api/v1/pedidos').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ items: [], total_items: 0 });
  });

  it('filtra por estado, por número / título de juego y por rango de fechas (día argentino)', async () => {
    const { token, id } = await usuario();
    const jRaro = await juego('Zanahoria Mágica Única');
    const jOtro = await juego('Otro Juego Cualquiera');
    const p1 = await comprar(token, jRaro);
    const p2 = await comprar(token, jOtro);
    await ctx.pg.query(`UPDATE orders SET status = 'delivered', created_at = '2026-03-10 15:00:00+00' WHERE id = $1`, [p1]);

    const get = (qs: string) => ctx.request.get(`/api/v1/pedidos?${qs}`).set(bearer(token));
    expect((await get('estado=delivered')).body.items.map((o: { id: string }) => o.id)).toEqual([p1]);
    expect((await get('estado=pending')).body.items.map((o: { id: string }) => o.id)).toEqual([p2]);
    expect((await get(`q=${encodeURIComponent('zanahoria')}`)).body.items.map((o: { id: string }) => o.id)).toEqual([p1]);

    const numero2 = (await ctx.pg.query(`SELECT order_number FROM orders WHERE id = $1`, [p2])).rows[0].order_number as string;
    expect((await get(`q=${encodeURIComponent(`#${numero2}`)}`)).body.items.map((o: { id: string }) => o.id)).toEqual([p2]);
    // Comodines literales: '%' no debe traer todo.
    expect((await get(`q=${encodeURIComponent('%')}`)).body.items).toHaveLength(0);

    // Ambos extremos inclusivos.
    expect((await get('desde=2026-03-10&hasta=2026-03-10')).body.items.map((o: { id: string }) => o.id)).toEqual([p1]);
    expect((await get('desde=2026-03-11&hasta=2026-03-12')).body.items).toHaveLength(0);
    expect(id).toBeTruthy();
  });

  it('A5 · desde posterior a hasta responde 422 con el mensaje del caso de uso', async () => {
    const { token } = await usuario();
    const res = await ctx.request.get('/api/v1/pedidos?desde=2026-05-02&hasta=2026-05-01').set(bearer(token));
    expect(res.status).toBe(422);
    expect(res.body.detail).toBe("La fecha 'desde' no puede ser posterior a la fecha 'hasta'.");
  });

  it('detalle: importes congelados, líneas con editorial/imagen y reseña habilitada solo en órdenes confirmadas', async () => {
    const { token } = await usuario();
    const j = await juego('Juego Detalle Test', 2000);
    const pedido = await comprar(token, j, 2);

    // Cambiar el precio vigente no altera lo que ya se compró (RN-13.3).
    await ctx.pg.query(`UPDATE products SET price = 99999 WHERE id = $1`, [j]);
    const antes = await ctx.request.get(`/api/v1/pedidos/${pedido}`).set(bearer(token));
    expect(antes.status).toBe(200);
    expect(antes.body).toMatchObject({ subtotal: 4000, descuento_total: 0, envio_costo: 0, total: 4000, estado: 'pending' });
    expect(antes.body.lineas[0]).toMatchObject({ juego_id: j, nombre: 'Juego Detalle Test', cantidad: 2, precio_unitario: 2000, subtotal: 4000, disponible: true, puede_resenar: false });
    expect(antes.body).not.toHaveProperty('billing_data');

    await ctx.pg.query(`UPDATE orders SET status = 'delivered' WHERE id = $1`, [pedido]);
    const entregado = await ctx.request.get(`/api/v1/pedidos/${pedido}`).set(bearer(token));
    expect(entregado.body.lineas[0].puede_resenar).toBe(true);

    // A6 · el juego se da de baja: se conserva la línea, ya sin ficha a la que ir.
    await ctx.pg.query(`UPDATE products SET is_active = false WHERE id = $1`, [j]);
    const baja = await ctx.request.get(`/api/v1/pedidos/${pedido}`).set(bearer(token));
    expect(baja.body.lineas[0]).toMatchObject({ nombre: 'Juego Detalle Test', disponible: false });
  });

  it('RN-13.1 · el detalle, el comprobante y el PDF de una orden ajena responden 404 con el mensaje del CU', async () => {
    const dueno = await usuario();
    const otro = await usuario();
    const pedido = await comprar(dueno.token, await juego('Juego Ajeno Test'));
    for (const ruta of ['', '/comprobante', '/resumen-pdf']) {
      const res = await ctx.request.get(`/api/v1/pedidos/${pedido}${ruta}`).set(bearer(otro.token));
      expect(res.status, ruta).toBe(404);
    }
    const res = await ctx.request.get(`/api/v1/pedidos/${pedido}`).set(bearer(otro.token));
    expect(res.body.detail).toBe('No tenés permisos para visualizar esta compra.');
  });

  it('comprobante: sin cargar → 404; cargado → URL firmada de vida corta; A3', async () => {
    const { token } = await usuario();
    const pedido = await comprar(token, await juego('Juego Comprobante Test'));

    expect((await ctx.request.get(`/api/v1/pedidos/${pedido}/comprobante`).set(bearer(token))).status).toBe(404);

    const subida = await ctx.request.post(`/api/v1/pedidos/${pedido}/comprobante`).set(bearer(token)).attach('comprobante', PNG, 'c.png');
    expect(subida.status).toBe(201);

    const lista = await ctx.request.get('/api/v1/pedidos').set(bearer(token));
    expect(lista.body.items[0].comprobante_cargado).toBe(true);

    const res = await ctx.request.get(`/api/v1/pedidos/${pedido}/comprobante`).set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.expira_en_segundos).toBe(300);
    expect(res.body.url).toMatch(/^https:\/\/mock-storage\.com\/comprobantes\/pedidos\//);

  });

  it('A4 · el PDF resumen sale con los importes congelados y no escribe nada en la base', async () => {
    const { token } = await usuario();
    const j = await juego('Juego PDF Test', 1500);
    const pedido = await comprar(token, j, 2);
    await ctx.pg.query(`UPDATE products SET price = 1 WHERE id = $1`, [j]);
    const antes = (await ctx.pg.query(`SELECT count(*)::int AS n FROM audit_log`)).rows[0].n as number;

    const res = await ctx.request
      .get(`/api/v1/pedidos/${pedido}/resumen-pdf`)
      .set(bearer(token))
      .buffer(true)
      .parse((r, cb) => {
        const trozos: Buffer[] = [];
        r.on('data', (c: Buffer) => trozos.push(c));
        r.on('end', () => cb(null, Buffer.concat(trozos)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="acalud-compra-.+\.pdf"/);
    const texto = (await pdfParse(res.body as Buffer)).text;
    expect(texto).toContain('Juego PDF Test');
    expect(texto).toContain('3.000,00');
    expect(texto).toContain('Acalud SRL');

    expect((await ctx.pg.query(`SELECT count(*)::int AS n FROM audit_log`)).rows[0].n).toBe(antes);
  });
});
