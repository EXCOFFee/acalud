import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ProcesarPago } from '../../src/modules/compras/application/procesar-pago';
import { MercadoPagoFakeAdapter } from '../../src/platform/pagos/mercado-pago-fake.adapter';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../../src/platform/pagos/payment-provider.port';
import { type CtxApp, levantarApp } from './helpers/app';

const MP_WEBHOOK_SECRET_TEST = 'secreto-de-prueba-integracion';
const PUNTO_RETIRO = 'Av. Corrientes 1234, CABA';

function firmarWebhookMp(dataId: string, xRequestId: string, secret = MP_WEBHOOK_SECRET_TEST) {
  const ts = Date.now().toString();
  const manifest = `id:${dataId};request-id:${xRequestId};ts:${ts};`;
  const hash = createHmac('sha256', secret).update(manifest).digest('hex');
  return { 'x-signature': `ts=${ts},v1=${hash}`, 'x-request-id': xRequestId };
}

// CU-12 v2 (Finalizar compra B2C) contra la app real + PostgreSQL real (Testcontainers):
// reserva de stock al crear la orden, concurrencia con FOR UPDATE, webhook idempotente,
// cancelación con restitución, transferencia con comprobante y retiro en el punto Acalud.
const PW = 'Correcta-bateria-caballo-grapa9';
const DOM = {
  calle: 'San Martín',
  numero: '123',
  codigo_postal: '1900',
  provincia: 'Buenos Aires',
  localidad: 'La Plata',
};
/** Firmas mínimas de archivo (RNF-02 valida el tipo REAL por los primeros bytes). */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);

let ctx: CtxApp;
let procesar: ProcesarPago;
let adminEmail: string;

beforeAll(async () => {
  process.env.MP_WEBHOOK_SECRET = MP_WEBHOOK_SECRET_TEST;
  process.env.ACALUD_CBU = '0000003100000000000001';
  process.env.ACALUD_ALIAS = 'ACALUD.JUEGOS';
  process.env.ACALUD_CUIT = '30-12345678-9';
  process.env.ACALUD_RAZON_SOCIAL = 'Acalud SRL';
  process.env.ACALUD_PUNTO_RETIRO = PUNTO_RETIRO;
  ctx = await levantarApp();
  procesar = ctx.app.get(ProcesarPago);
  adminEmail = `${randomUUID()}@acalud.test`;
  await ctx.request.post('/api/v1/auth/registro').send({ email: adminEmail, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Ad Min', acepta_terminos: true });
  await ctx.pg.query(`UPDATE users SET role = 'admin' WHERE email = $1`, [adminEmail]);
});

afterAll(async () => {
  await ctx?.detener();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function usuario(): Promise<{ token: string; email: string; id: string }> {
  const email = `${randomUUID()}@escuela.edu.ar`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'N A', acepta_terminos: true });
  const login = await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW });
  const id = (await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email])).rows[0]!.id;
  return { token: login.body.token as string, email, id };
}

async function crearJuego(precio: number, stock: number): Promise<string> {
  const id = randomUUID();
  await ctx.pg.query(`INSERT INTO products (id, name, price, stock, is_active) VALUES ($1,$2,$3,$4,true)`, [
    id,
    `J-${id.slice(0, 8)}`,
    precio,
    stock,
  ]);
  return id;
}

const agregar = (t: string, juego: string, cant: number) =>
  ctx.request.put(`/api/v1/carrito/lineas/${juego}`).set(bearer(t)).send({ cantidad: cant });

type Modalidad = 'home_delivery' | 'branch_pickup' | 'acalud_pickup';

/** El total que ve el comprador en el Paso 3: carrito + envío cotizado por el servidor (CU-11). */
async function totalVisto(t: string, modalidad: Modalidad): Promise<number> {
  const carrito = (await ctx.request.get('/api/v1/carrito').set(bearer(t))).body as {
    total: number;
    lineas: { juego_id: string; cantidad: number }[];
  };
  if (modalidad === 'acalud_pickup' || carrito.lineas.length === 0) return carrito.total;
  const r = await ctx.request
    .post('/api/v1/shipping/calculate')
    .send({ codigo_postal: '1900', items: carrito.lineas.map((l) => ({ product_id: l.juego_id, quantity: l.cantidad })) });
  const opcion = (r.body.opciones as { modalidad: string; costo: number }[]).find((o) => o.modalidad === modalidad)!;
  return Math.round((carrito.total + opcion.costo) * 100) / 100;
}

async function checkout(
  t: string,
  o: { medio?: 'mercado_pago' | 'bank_transfer'; modalidad?: Modalidad; total?: number } = {},
) {
  const modalidad = o.modalidad ?? 'home_delivery';
  const total = o.total ?? (await totalVisto(t, modalidad));
  return ctx.request
    .post('/api/v1/checkout')
    .set(bearer(t))
    .send({
      medio_pago: o.medio ?? 'mercado_pago',
      modalidad_envio: modalidad,
      ...(modalidad === 'acalud_pickup' ? {} : { codigo_postal: '1900', domicilio: DOM }),
      total_esperado: total,
    });
}

async function stock(juegoId: string): Promise<number> {
  return (await ctx.pg.query<{ s: number }>(`SELECT stock AS s FROM products WHERE id = $1`, [juegoId])).rows[0]!.s;
}

async function orden(pedidoId: string) {
  const r = await ctx.pg.query<{
    status: string;
    payment_method: string;
    payment_id_mp: string | null;
    payment_preference_id: string | null;
    transfer_receipt_url: string | null;
    shipping_method: string;
    shipping_cost: number;
    shipping_street: string | null;
    cart_id: string | null;
  }>(
    `SELECT status, payment_method, payment_id_mp, payment_preference_id, transfer_receipt_url, shipping_method,
            shipping_cost::float8 AS shipping_cost, shipping_street, cart_id
       FROM orders WHERE id = $1`,
    [pedidoId],
  );
  return r.rows[0]!;
}

async function lineasCarrito(t: string): Promise<number> {
  return ((await ctx.request.get('/api/v1/carrito').set(bearer(t))).body.lineas as unknown[]).length;
}

async function auditoria(pedidoId: string): Promise<{ action: string; module: string | null }[]> {
  const r = await ctx.pg.query<{ action: string; module: string | null }>(
    `SELECT action, module FROM audit_log WHERE entity_id = $1 ORDER BY created_at, id`,
    [pedidoId],
  );
  return r.rows;
}

async function correos(template: string, destinatario: string): Promise<number> {
  return (
    await ctx.pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM outbox_emails WHERE template = $1 AND recipient = $2`, [
      template,
      destinatario,
    ])
  ).rows[0]!.n;
}

describe('CU-12 · Mercado Pago (flujo principal)', () => {
  it('crea la orden pending reservando stock y vaciando el carrito; el webhook la pasa a paid', async () => {
    const { token, email } = await usuario();
    const jx = await crearJuego(10000, 5);
    const jy = await crearJuego(5000, 5);
    await agregar(token, jx, 2);
    await agregar(token, jy, 1);

    const co = await checkout(token);
    expect(co.status).toBe(201);
    const pedidoId = co.body.pedido_id as string;
    expect(co.body.init_point).toContain(pedidoId);
    expect(co.body.medio_pago).toBe('mercado_pago');
    expect(co.body.transferencia).toBeNull();
    expect(co.body.resumen.subtotal).toBe(25000);

    // RN-12.3: stock reservado al crear la orden; paso 6: carrito vacío; paso 7: preferencia guardada.
    expect(await stock(jx)).toBe(3);
    expect(await stock(jy)).toBe(4);
    expect(await lineasCarrito(token)).toBe(0);
    const creada = await orden(pedidoId);
    expect(creada).toMatchObject({ status: 'pending', payment_method: 'mercado_pago', payment_preference_id: `fake-pref-${pedidoId}`, cart_id: null });
    expect(await auditoria(pedidoId)).toEqual([{ action: 'order_created', module: 'b2c' }]);

    const paymentId = MercadoPagoFakeAdapter.paymentIdDe(pedidoId);
    expect(await procesar.ejecutar(paymentId)).toBe('paid');
    expect(await orden(pedidoId)).toMatchObject({ status: 'paid', payment_id_mp: paymentId });
    expect(await stock(jx)).toBe(3); // el pago no vuelve a descontar
    expect(await correos('confirmacion_compra', email)).toBe(1);
    expect((await auditoria(pedidoId)).map((a) => a.action)).toEqual(['order_created', 'order_paid_mp']);
  });

  it('A5 · webhook duplicado (mismo payment_id) = no-op, sin segundo correo', async () => {
    const { token, email } = await usuario();
    const jx = await crearJuego(10000, 10);
    await agregar(token, jx, 2);
    const pedidoId = (await checkout(token)).body.pedido_id as string;
    const paymentId = MercadoPagoFakeAdapter.paymentIdDe(pedidoId);

    expect(await procesar.ejecutar(paymentId)).toBe('paid');
    expect(await procesar.ejecutar(paymentId)).toBe('already_processed');
    expect(await stock(jx)).toBe(8);
    expect(await correos('confirmacion_compra', email)).toBe(1);
  });

  it('A4 · pago rechazado → cancelled y el stock vuelve (kardex), con auditoría', async () => {
    const { token } = await usuario();
    const jx = await crearJuego(10000, 5);
    await agregar(token, jx, 2);
    const pedidoId = (await checkout(token)).body.pedido_id as string;
    expect(await stock(jx)).toBe(3);

    expect(await procesar.ejecutar(MercadoPagoFakeAdapter.paymentRechazadoDe(pedidoId))).toBe('cancelled');
    expect((await orden(pedidoId)).status).toBe('cancelled');
    expect(await stock(jx)).toBe(5);
    expect((await auditoria(pedidoId)).map((a) => a.action)).toEqual(['order_created', 'order_payment_failed_cancelled']);

    // V54: un aprobado posterior de la misma preferencia no reabre la orden; queda la alerta.
    expect(await procesar.ejecutar(MercadoPagoFakeAdapter.paymentIdDe(pedidoId))).toBe('already_processed');
    expect((await orden(pedidoId)).status).toBe('cancelled');
    expect(await stock(jx)).toBe(5);
    expect((await auditoria(pedidoId)).at(-1)?.action).toBe('order_payment_after_close');
  });

  it('A6 · pago pendiente de acreditación: sigue pending con el id guardado y después se aprueba', async () => {
    const { token } = await usuario();
    const jx = await crearJuego(10000, 5);
    await agregar(token, jx, 1);
    const pedidoId = (await checkout(token)).body.pedido_id as string;
    const pendiente = MercadoPagoFakeAdapter.paymentPendienteDe(pedidoId);

    expect(await procesar.ejecutar(pendiente)).toBe('pending');
    expect(await procesar.ejecutar(pendiente)).toBe('pending'); // reintento: sin efectos
    expect(await orden(pedidoId)).toMatchObject({ status: 'pending', payment_id_mp: pendiente });
    expect(await stock(jx)).toBe(4);

    expect(await procesar.ejecutar(MercadoPagoFakeAdapter.paymentIdDe(pedidoId))).toBe('paid');
    expect(await stock(jx)).toBe(4);
  });

  it('A3 · dos compras simultáneas por la última unidad: una crea la orden, la otra recibe 409 con el juego', async () => {
    const jz = await crearJuego(8000, 1);
    const u1 = await usuario();
    const u2 = await usuario();
    await agregar(u1.token, jz, 1);
    await agregar(u2.token, jz, 1);
    const [t1, t2] = [await totalVisto(u1.token, 'home_delivery'), await totalVisto(u2.token, 'home_delivery')];

    const [r1, r2] = await Promise.all([checkout(u1.token, { total: t1 }), checkout(u2.token, { total: t2 })]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const perdedor = r1.status === 409 ? r1 : r2;
    expect(perdedor.body.type).toBe('urn:acalud:problema:checkout-sin-stock');
    expect(perdedor.body.juegos).toEqual([{ juego_id: jz, nombre: `J-${jz.slice(0, 8)}`, disponible: 0 }]);
    expect(await stock(jz)).toBe(0); // descontado exactamente una vez
    // El carrito del que perdió queda intacto (rollback).
    expect(await lineasCarrito(r1.status === 409 ? u1.token : u2.token)).toBe(1);
  });

  it('A7 · el total visto no coincide → 409 con el resumen actualizado, sin orden ni reserva', async () => {
    const { token } = await usuario();
    const jx = await crearJuego(10000, 5);
    await agregar(token, jx, 1);
    const real = await totalVisto(token, 'home_delivery');

    const r = await checkout(token, { total: real - 1 });
    expect(r.status).toBe(409);
    expect(r.body.type).toBe('urn:acalud:problema:importes-actualizados');
    expect(r.body.resumen).toMatchObject({ subtotal: 10000, descuento_total: 0, total: real });
    expect(await stock(jx)).toBe(5);
    expect(await lineasCarrito(token)).toBe(1);
    expect((await checkout(token, { total: real })).status).toBe(201);
  });

  it('A8 · Mercado Pago no responde → 503 y rollback completo (sin orden, stock ni carrito tocados)', async () => {
    const { token, id } = await usuario();
    const jx = await crearJuego(10000, 5);
    await agregar(token, jx, 2);
    const pagos = ctx.app.get<PaymentProvider>(PAYMENT_PROVIDER);
    const espia = vi.spyOn(pagos, 'crearPreferencia').mockRejectedValueOnce(new Error('MP 500'));
    try {
      expect((await checkout(token)).status).toBe(503);
    } finally {
      espia.mockRestore();
    }
    expect(await stock(jx)).toBe(5);
    expect(await lineasCarrito(token)).toBe(1);
    expect((await ctx.pg.query(`SELECT 1 FROM orders WHERE user_id = $1`, [id])).rows).toHaveLength(0);
  });

  it('carrito vacío → 422; la cuenta sin verificar puede comprar; una segunda compra con otro pedido pendiente → 201', async () => {
    const { token } = await usuario(); // registro sin verificar el correo
    expect((await checkout(token, { total: 0 })).status).toBe(422);
    const jx = await crearJuego(10000, 5);
    await agregar(token, jx, 1);
    expect((await checkout(token)).status).toBe(201);
    // 0048: ya no hay "un pedido pendiente por carrito"; el carrito se vació y se vuelve a llenar.
    await agregar(token, jx, 1);
    expect((await checkout(token)).status).toBe(201);
  });

  it('A8 · domicilio incompleto para envío por correo → 422', async () => {
    const { token } = await usuario();
    const jx = await crearJuego(10000, 5);
    await agregar(token, jx, 1);
    const r = await ctx.request
      .post('/api/v1/checkout')
      .set(bearer(token))
      .send({ medio_pago: 'mercado_pago', modalidad_envio: 'home_delivery', total_esperado: 10000 });
    expect(r.status).toBe(422);
  });

  it('orden de v1 (sin reserva en el kardex): el stock se descuenta al aprobarse el pago', async () => {
    const { id } = await usuario();
    const jx = await crearJuego(1000, 3);
    const o = await ctx.pg.query<{ id: string }>(
      `INSERT INTO orders (order_number, order_type, user_id, shipping_method, shipping_cost, total_amount)
       VALUES ($1, 'b2c', $2, 'home_delivery', 0, 2000) RETURNING id`,
      [`ACA-V1-${randomUUID().slice(0, 6)}`, id],
    );
    const pedidoId = o.rows[0]!.id;
    await ctx.pg.query(
      `INSERT INTO order_items (order_id, product_id, product_name_snapshot, quantity, unit_price) VALUES ($1, $2, 'J', 2, 1000)`,
      [pedidoId, jx],
    );
    // El fake responde con el monto de la preferencia: se registra como lo habría hecho v1.
    await ctx.app.get<PaymentProvider>(PAYMENT_PROVIDER).crearPreferencia({ pedido_id: pedidoId, monto_total: 2000, descripcion: 'v1' });

    expect(await procesar.ejecutar(MercadoPagoFakeAdapter.paymentIdDe(pedidoId))).toBe('paid');
    expect(await stock(jx)).toBe(1);
  });
});

describe('CU-12 A2 · Transferencia bancaria', () => {
  it('los medios de pago informan los datos de la transferencia (V50)', async () => {
    const { token } = await usuario();
    const r = await ctx.request.get('/api/v1/checkout/medios-de-pago').set(bearer(token));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      mercado_pago: true,
      transferencia: { cbu: '0000003100000000000001', alias: 'ACALUD.JUEGOS', cuit: '30-12345678-9', titular: 'Acalud SRL', vigencia_horas: 48 },
    });
    expect((await ctx.request.get('/api/v1/checkout/medios-de-pago')).status).toBe(401);
  });

  it('crea la orden pending por transferencia, reserva stock y avisa al comprador y al Backoffice', async () => {
    const { token, email } = await usuario();
    const jx = await crearJuego(10000, 5);
    await agregar(token, jx, 1);

    const r = await checkout(token, { medio: 'bank_transfer' });
    expect(r.status).toBe(201);
    expect(r.body.init_point).toBeNull();
    expect(r.body.transferencia).toMatchObject({ cbu: '0000003100000000000001', vigencia_horas: 48 });
    const pedidoId = r.body.pedido_id as string;
    expect(await orden(pedidoId)).toMatchObject({ status: 'pending', payment_method: 'bank_transfer', payment_preference_id: null });
    expect(await stock(jx)).toBe(4);
    expect(await auditoria(pedidoId)).toEqual([{ action: 'order_created_transfer', module: 'b2c' }]);
    expect(await correos('pedido_transferencia', email)).toBe(1);
    expect(await correos('transferencia_a_verificar', adminEmail)).toBeGreaterThanOrEqual(1);
  });

  it('comprobante: PNG real → se guarda en el bucket privado; reemplazarlo borra el anterior', async () => {
    const { token } = await usuario();
    const jx = await crearJuego(10000, 5);
    await agregar(token, jx, 1);
    const pedidoId = (await checkout(token, { medio: 'bank_transfer' })).body.pedido_id as string;

    const subir = () =>
      ctx.request.post(`/api/v1/pedidos/${pedidoId}/comprobante`).set(bearer(token)).attach('comprobante', PNG, 'comprobante.png');
    const r1 = await subir();
    expect(r1.status).toBe(201);
    expect(r1.body).toMatchObject({ comprobante_cargado: true });
    const ruta1 = (await orden(pedidoId)).transfer_receipt_url!;
    expect(ruta1).toMatch(new RegExp(`^pedidos/${pedidoId}/comprobante-\\d+\\.png$`));
    expect(ctx.storageMock.has(`comprobantes/${ruta1}`)).toBe(true);
    // CU-13 A3: el Backoffice es avisado de que hay un comprobante para validar.
    expect(await correos('comprobante_pedido_cargado', adminEmail)).toBeGreaterThanOrEqual(1);

    await new Promise((r) => setTimeout(r, 5));
    expect((await subir()).status).toBe(201);
    const ruta2 = (await orden(pedidoId)).transfer_receipt_url!;
    expect(ruta2).not.toBe(ruta1);
    expect(ctx.storageMock.has(`comprobantes/${ruta1}`)).toBe(false);

    const detalle = await ctx.request.get(`/api/v1/pedidos/${pedidoId}`).set(bearer(token));
    expect(detalle.body).toMatchObject({ medio_pago: 'bank_transfer', comprobante_cargado: true, modalidad_envio: 'home_delivery' });
  });

  it('comprobante inválido (texto disfrazado de PDF) → 422; en un pedido de Mercado Pago → 409; ajeno → 404', async () => {
    const { token } = await usuario();
    const jx = await crearJuego(10000, 5);
    await agregar(token, jx, 1);
    const transferencia = (await checkout(token, { medio: 'bank_transfer' })).body.pedido_id as string;
    await agregar(token, jx, 1);
    const mp = (await checkout(token)).body.pedido_id as string;

    const falso = await ctx.request
      .post(`/api/v1/pedidos/${transferencia}/comprobante`)
      .set(bearer(token))
      .attach('comprobante', Buffer.from('no soy un pdf'), { filename: 'x.pdf', contentType: 'application/pdf' });
    expect(falso.status).toBe(422);
    expect(falso.body.detail).toBe('El comprobante debe ser un PDF, JPG o PNG.');

    const enMp = await ctx.request.post(`/api/v1/pedidos/${mp}/comprobante`).set(bearer(token)).attach('comprobante', PNG, 'c.png');
    expect(enMp.status).toBe(409);

    const otro = await usuario();
    const ajeno = await ctx.request.post(`/api/v1/pedidos/${transferencia}/comprobante`).set(bearer(otro.token)).attach('comprobante', PNG, 'c.png');
    expect(ajeno.status).toBe(404);
  });
});

describe('CU-12 · Retiro en punto Acalud (V53)', () => {
  it('se ofrece en la cotización y crea la orden sin costo de envío ni domicilio', async () => {
    const { token } = await usuario();
    const jx = await crearJuego(10000, 5);
    await agregar(token, jx, 1);

    const cot = await ctx.request.post('/api/v1/shipping/calculate').send({ codigo_postal: '1900', items: [{ product_id: jx, quantity: 1 }] });
    expect(cot.body.opciones.at(-1)).toMatchObject({ modalidad: 'acalud_pickup', costo: 0, plazo_estimado_dias: null, direccion_retiro: PUNTO_RETIRO });

    const r = await checkout(token, { modalidad: 'acalud_pickup' });
    expect(r.status).toBe(201);
    expect(r.body.resumen).toMatchObject({ envio_costo: 0, total: 10000 });
    expect(await orden(r.body.pedido_id as string)).toMatchObject({ shipping_method: 'acalud_pickup', shipping_cost: 0, shipping_street: null });
  });
});

describe('Webhook de Mercado Pago (HTTP, firma real — CU-12 A5, RNF-04)', () => {
  async function pedidoPendiente(): Promise<{ pedidoId: string; jx: string }> {
    const { token } = await usuario();
    const jx = await crearJuego(10000, 5);
    await agregar(token, jx, 1);
    return { pedidoId: (await checkout(token)).body.pedido_id as string, jx };
  }

  it('sin header x-signature → 401, la orden no se toca', async () => {
    const { pedidoId } = await pedidoPendiente();
    const r = await ctx.request.post(`/api/v1/webhooks/mercadopago?data.id=${MercadoPagoFakeAdapter.paymentIdDe(pedidoId)}`);
    expect(r.status).toBe(401);
    expect((await orden(pedidoId)).status).toBe('pending');
  });

  it('firma calculada con un secreto incorrecto → 401, la orden no se toca', async () => {
    const { pedidoId } = await pedidoPendiente();
    const paymentId = MercadoPagoFakeAdapter.paymentIdDe(pedidoId);
    const r = await ctx.request
      .post(`/api/v1/webhooks/mercadopago?data.id=${paymentId}`)
      .set(firmarWebhookMp(paymentId, 'req-falso', 'secreto-equivocado'));
    expect(r.status).toBe(401);
    expect((await orden(pedidoId)).status).toBe('pending');
  });

  it('B-8 · con MP_WEBHOOK_TOLERANCIA_S, un ts más viejo que la ventana → 401 aunque la firma sea válida; sin ella se acepta', async () => {
    const { pedidoId } = await pedidoPendiente();
    const paymentId = MercadoPagoFakeAdapter.paymentIdDe(pedidoId);
    // MP firma `ts` en segundos; uno de hace 20 minutos (un reintento a los 15 min ya estaría afuera de 300 s).
    const ts = String(Math.floor(Date.now() / 1000) - 20 * 60);
    const hash = createHmac('sha256', MP_WEBHOOK_SECRET_TEST).update(`id:${paymentId};request-id:req-viejo;ts:${ts};`).digest('hex');
    const cabeceras = { 'x-signature': `ts=${ts},v1=${hash}`, 'x-request-id': 'req-viejo' };
    const previo = process.env.MP_WEBHOOK_TOLERANCIA_S;
    process.env.MP_WEBHOOK_TOLERANCIA_S = '300';
    try {
      const r = await ctx.request.post(`/api/v1/webhooks/mercadopago?data.id=${paymentId}`).set(cabeceras);
      expect(r.status).toBe(401);
      expect((await orden(pedidoId)).status).toBe('pending');
    } finally {
      if (previo === undefined) delete process.env.MP_WEBHOOK_TOLERANCIA_S;
      else process.env.MP_WEBHOOK_TOLERANCIA_S = previo;
    }
    // Por defecto (sin tolerancia) el mismo aviso se procesa: la pasarela confirma el pago.
    const r = await ctx.request.post(`/api/v1/webhooks/mercadopago?data.id=${paymentId}`).set(cabeceras);
    expect(r.status).toBe(200);
    expect((await orden(pedidoId)).status).toBe('paid');
  });

  it('firma válida → 200 y paid; repetirla es idempotente', async () => {
    const { pedidoId, jx } = await pedidoPendiente();
    const paymentId = MercadoPagoFakeAdapter.paymentIdDe(pedidoId);
    const r1 = await ctx.request.post(`/api/v1/webhooks/mercadopago?data.id=${paymentId}`).set(firmarWebhookMp(paymentId, 'req-1'));
    expect(r1.status).toBe(200);
    expect(r1.body.resultado).toBe('paid');
    const r2 = await ctx.request.post(`/api/v1/webhooks/mercadopago?data.id=${paymentId}`).set(firmarWebhookMp(paymentId, 'req-2'));
    expect(r2.body.resultado).toBe('already_processed');
    expect(await stock(jx)).toBe(4);
  });
});

describe('CU-11 ↔ CU-12 · el envío cobrado es el mismo que se cotizó', () => {
  for (const modalidad of ['home_delivery', 'branch_pickup'] as const) {
    it(`${modalidad}: shipping_cost de la orden = costo de /shipping/calculate`, async () => {
      const { token } = await usuario();
      const juego = await crearJuego(10000, 10);
      await ctx.pg.query(`UPDATE products SET weight_grams = 2500 WHERE id = $1`, [juego]);
      await agregar(token, juego, 2);
      const cot = await ctx.request
        .post('/api/v1/shipping/calculate')
        .send({ codigo_postal: '1900', items: [{ product_id: juego, quantity: 2 }] });
      const cotizado = (cot.body.opciones as { modalidad: string; costo: number }[]).find((o) => o.modalidad === modalidad)!.costo;

      const res = await checkout(token, { modalidad });
      expect(res.status).toBe(201);
      expect((await orden(res.body.pedido_id as string)).shipping_cost).toBe(cotizado);
      expect(res.body.resumen.total).toBe(2 * 10000 + cotizado);
    });
  }
});
