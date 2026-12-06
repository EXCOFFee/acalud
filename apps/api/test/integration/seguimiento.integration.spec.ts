import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-14 · Seguir Pedido Logístico — contra la app real + PostgreSQL real (Testcontainers).
describe('CU-14 · Seguimiento de pedido (proveedor operativo)', () => {
  let ctx: CtxApp;
  let token: string;
  let userId: string;
  let ordenEnviadaId: string;
  let ordenEntregadaId: string;
  let ordenSinTrackingId: string;
  let ordenNoDespachadaId: string;
  let ordenCanceladaId: string;
  let ordenRetiroId: string;

  beforeAll(async () => {
    process.env.SHIPPING_ADAPTER = 'micorreo'; // el fake devuelve eventos reales (no lanza)
    process.env.ACALUD_PUNTO_RETIRO = 'Av. Corrientes 1234, CABA';
    process.env.ACALUD_HORARIO_RETIRO = 'Lun a Vie de 9 a 17 h';
    ctx = await levantarApp();

    const PW = 'Password123!';
    await ctx.request
      .post('/api/v1/auth/registro')
      .send({ email: 'seguimiento@test.com', contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Test User', acepta_terminos: true });
    await ctx.pg.query(`UPDATE users SET email_verified = true WHERE email = $1`, ['seguimiento@test.com']);
    const login = await ctx.request.post('/api/v1/auth/sesion').send({ email: 'seguimiento@test.com', contrasena: PW });
    token = login.body.token;
    userId = (await ctx.pg.query(`SELECT id FROM users WHERE email = $1`, ['seguimiento@test.com'])).rows[0].id;

    const crearOrden = async (status: string, trackingCode: string | null) => {
      const r = await ctx.pg.query(
        `INSERT INTO orders (order_number, order_type, user_id, total_amount, status, shipping_method, tracking_code)
         VALUES (gen_random_uuid(), 'b2c', $1, 1000, $2, 'home_delivery', $3) RETURNING id`,
        [userId, status, trackingCode],
      );
      return r.rows[0].id as string;
    };

    ordenEnviadaId = await crearOrden('shipped', 'CA123AR');
    ordenEntregadaId = await crearOrden('delivered', 'CA456AR');
    ordenSinTrackingId = await crearOrden('shipped', null);
    ordenNoDespachadaId = await crearOrden('paid', null);
    ordenCanceladaId = await crearOrden('cancelled', null);
    ordenRetiroId = (
      await ctx.pg.query(
        `INSERT INTO orders (order_number, order_type, user_id, total_amount, status, shipping_method)
         VALUES (gen_random_uuid(), 'b2c', $1, 1000, 'preparing', 'acalud_pickup') RETURNING id`,
        [userId],
      )
    ).rows[0].id as string;
  });

  afterAll(async () => {
    await ctx?.detener();
  });

  it('sin sesión responde 401', async () => {
    const res = await ctx.request.get(`/api/v1/pedidos/${ordenEnviadaId}/tracking`);
    expect(res.status).toBe(401);
  });

  it('flujo principal: devuelve estado, eventos y datos del proveedor, y los cachea', async () => {
    const res = await ctx.request
      .get(`/api/v1/pedidos/${ordenEnviadaId}/tracking`)
      .set('Cookie', `acalud_sesion=${token}`);

    expect(res.status).toBe(200);
    expect(res.body.movimientos.estado_actual).toBe('in_transit');
    expect(res.body.movimientos.eventos.length).toBeGreaterThan(0);
    expect(res.body.movimientos.fecha_estimada_entrega).toBeDefined();
    expect(res.body.movimientos.desde_cache).toBe(false);
    expect(res.body.despacho).toMatchObject({ operador: 'Correo Argentino', tracking_code: 'CA123AR' });

    const cache = await ctx.pg.query('SELECT * FROM order_tracking_events WHERE order_id = $1', [ordenEnviadaId]);
    expect(cache.rows.length).toBeGreaterThan(0);
  });

  it('RN-003: una segunda consulta inmediata sirve desde caché (mismos eventos)', async () => {
    const res = await ctx.request
      .get(`/api/v1/pedidos/${ordenEnviadaId}/tracking`)
      .set('Cookie', `acalud_sesion=${token}`);
    expect(res.status).toBe(200);
    expect(res.body.movimientos.desde_cache).toBe(true);
  });

  it('A2: pedido sin despachar responde 200 con el mensaje del estado y sin consultar al correo', async () => {
    const res = await ctx.request
      .get(`/api/v1/pedidos/${ordenNoDespachadaId}/tracking`)
      .set('Cookie', `acalud_sesion=${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      estado: 'paid',
      mensaje: 'Pago confirmado. Tu pedido pasará a preparación a la brevedad.',
      despacho: null,
      movimientos: { estado: 'no_aplica', eventos: [] },
    });
    expect(res.body.hitos.map((h: { clave: string }) => h.clave)).toEqual(['creado', 'pagado', 'preparacion', 'despachado', 'entregado']);
  });

  it('despachada sin código (dato inconsistente): 200 con aviso, sin romper', async () => {
    const res = await ctx.request
      .get(`/api/v1/pedidos/${ordenSinTrackingId}/tracking`)
      .set('Cookie', `acalud_sesion=${token}`);
    expect(res.status).toBe(200);
    expect(res.body.despacho.tracking_code).toBeNull();
  });

  it('A4: cancelada devuelve la fecha de cancelación', async () => {
    const res = await ctx.request.get(`/api/v1/pedidos/${ordenCanceladaId}/tracking`).set('Cookie', `acalud_sesion=${token}`);
    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('cancelled');
    expect(res.body.cancelado_en).toEqual(expect.any(String));
  });

  it('A3: retiro en el punto Acalud muestra dirección, horario y código de orden', async () => {
    const res = await ctx.request.get(`/api/v1/pedidos/${ordenRetiroId}/tracking`).set('Cookie', `acalud_sesion=${token}`);
    expect(res.status).toBe(200);
    expect(res.body.retiro).toMatchObject({ direccion: 'Av. Corrientes 1234, CABA', horario: 'Lun a Vie de 9 a 17 h' });
    expect(res.body.retiro.codigo_orden).toEqual(expect.any(String));
    expect(res.body.despacho).toBeNull();
  });

  it('bloque 1: los hitos salen de la auditoría', async () => {
    await ctx.pg.query(
      `INSERT INTO audit_log (action, entity_type, entity_id, actor_user_id, new_values, module)
       VALUES ('order_shipped', 'orders', $1, NULL, '{}'::jsonb, 'b2c')`,
      [ordenEnviadaId],
    );
    const res = await ctx.request.get(`/api/v1/pedidos/${ordenEnviadaId}/tracking`).set('Cookie', `acalud_sesion=${token}`);
    const hito = res.body.hitos.find((h: { clave: string }) => h.clave === 'despachado');
    expect(hito.fecha).toEqual(expect.any(String));
  });

  it('solo lectura: consultar el seguimiento no cambia el estado de la orden aunque el correo diga entregado', async () => {
    const antes = (await ctx.pg.query(`SELECT status FROM orders WHERE id = $1`, [ordenEnviadaId])).rows[0].status;
    await ctx.request.get(`/api/v1/pedidos/${ordenEnviadaId}/tracking`).set('Cookie', `acalud_sesion=${token}`);
    expect((await ctx.pg.query(`SELECT status FROM orders WHERE id = $1`, [ordenEnviadaId])).rows[0].status).toBe(antes);
  });

  it('orden ajena o inexistente responde 404', async () => {
    const res = await ctx.request
      .get('/api/v1/pedidos/dddddddd-dddd-4ddd-8ddd-dddddddddddd/tracking')
      .set('Cookie', `acalud_sesion=${token}`);
    expect(res.status).toBe(404);
    expect(res.body.detail).toBe('No encontramos el pedido solicitado.');
  });

  it('pedido ya entregado también admite seguimiento (RN-001)', async () => {
    const res = await ctx.request
      .get(`/api/v1/pedidos/${ordenEntregadaId}/tracking`)
      .set('Cookie', `acalud_sesion=${token}`);
    expect(res.status).toBe(200);
  });
});

describe('CU-14 · Seguimiento de pedido (proveedor sin capacidad de tracking)', () => {
  let ctx: CtxApp;
  let token: string;
  let userId: string;
  let ordenId: string;
  let ordenConCacheId: string;

  beforeAll(async () => {
    process.env.SHIPPING_ADAPTER = 'tabla'; // TarifaLocalFakeAdapter: consultarTracking siempre lanza
    ctx = await levantarApp();

    const PW = 'Password123!';
    await ctx.request
      .post('/api/v1/auth/registro')
      .send({ email: 'seguimiento2@test.com', contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Test User', acepta_terminos: true });
    await ctx.pg.query(`UPDATE users SET email_verified = true WHERE email = $1`, ['seguimiento2@test.com']);
    const login = await ctx.request.post('/api/v1/auth/sesion').send({ email: 'seguimiento2@test.com', contrasena: PW });
    token = login.body.token;
    userId = (await ctx.pg.query(`SELECT id FROM users WHERE email = $1`, ['seguimiento2@test.com'])).rows[0].id;

    const orden1 = await ctx.pg.query(
      `INSERT INTO orders (order_number, order_type, user_id, total_amount, status, shipping_method, tracking_code)
       VALUES (gen_random_uuid(), 'b2c', $1, 1000, 'shipped', 'home_delivery', 'CA999AR') RETURNING id`,
      [userId],
    );
    ordenId = orden1.rows[0].id;

    const orden2 = await ctx.pg.query(
      `INSERT INTO orders (order_number, order_type, user_id, total_amount, status, shipping_method, tracking_code)
       VALUES (gen_random_uuid(), 'b2c', $1, 1000, 'shipped', 'home_delivery', 'CA888AR') RETURNING id`,
      [userId],
    );
    ordenConCacheId = orden2.rows[0].id;
    // Precarga un estado "último conocido" para simular una consulta previa exitosa (RNF-007).
    await ctx.pg.query(
      `INSERT INTO order_tracking_events (order_id, status, location, description, event_date, fetched_at)
       VALUES ($1, 'in_transit', 'CABA', 'último estado antes de que el proveedor cayera', now() - interval '1 day', now() - interval '1 day')`,
      [ordenConCacheId],
    );
  });

  afterAll(async () => {
    await ctx?.detener();
  });

  it('A5 / RN-14.4: sin caché previa y proveedor caído responde 200 con el estado interno y el código', async () => {
    const res = await ctx.request
      .get(`/api/v1/pedidos/${ordenId}/tracking`)
      .set('Cookie', `acalud_sesion=${token}`);
    expect(res.status).toBe(200);
    expect(res.body.movimientos.estado).toBe('no_disponible');
    expect(res.body.despacho.tracking_code).toBe('CA999AR');
    expect(res.body.estado).toBe('shipped');
  });

  it('RNF-007: con caché previa (aunque vencida) y proveedor caído, devuelve el último estado conocido', async () => {
    const res = await ctx.request
      .get(`/api/v1/pedidos/${ordenConCacheId}/tracking`)
      .set('Cookie', `acalud_sesion=${token}`);
    expect(res.status).toBe(200);
    expect(res.body.movimientos.desde_cache).toBe(true);
    expect(res.body.movimientos.eventos[0].descripcion).toBe('último estado antes de que el proveedor cayera');
  });
});
