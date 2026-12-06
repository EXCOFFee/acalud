import { createHmac, randomUUID } from 'node:crypto';
import { MercadoPagoFakeAdapter } from '../../src/platform/pagos/mercado-pago-fake.adapter';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-18 (v2) · Aprobar Presupuesto y Registrar Pago B2B — lado Encargado, app real + PostgreSQL real.
const PW = 'Correcta-bateria-caballo-grapa9';
const MP_SECRET = 'secreto-webhook-b2b-test';

/** Firma un aviso como Mercado Pago (manifest id;request-id;ts con HMAC-SHA256). */
function firmar(dataId: string, secret = MP_SECRET) {
  const ts = Date.now().toString();
  const requestId = randomUUID();
  const hash = createHmac('sha256', secret).update(`id:${dataId};request-id:${requestId};ts:${ts};`).digest('hex');
  return { 'x-signature': `ts=${ts},v1=${hash}`, 'x-request-id': requestId };
}

let ctx: CtxApp;
let admin: string;
let juego: string;

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function cuenta(rol: 'buyer' | 'admin' = 'buyer'): Promise<{ token: string; email: string; id: string }> {
  const email = `${randomUUID()}@escuela.edu.ar`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Elena Encargada', acepta_terminos: true });
  await ctx.pg.query(`UPDATE users SET email_verified = true, role = $2 WHERE email = $1`, [email, rol]);
  const token = (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
  const id = (await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email])).rows[0]!.id;
  return { token, email, id };
}

async function dia(delta = 0): Promise<string> {
  const r = await ctx.pg.query<{ d: string }>(
    `SELECT to_char((now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + $1::int, 'YYYY-MM-DD') AS d`,
    [delta],
  );
  return r.rows[0]!.d;
}

interface Escenario {
  institucionId: string;
  encargado: Awaited<ReturnType<typeof cuenta>>;
  cotizacionId: string;
  numero: number;
}

/** Escuela + solicitud (CU-17) + presupuesto emitido por Acalud (CU-33). */
async function presupuestoEmitido(extra: Record<string, unknown> = {}): Promise<Escenario> {
  const encargado = await cuenta();
  const inst = await ctx.request
    .post('/api/v1/instituciones')
    .set(bearer(encargado.token))
    .send(cuerpoInstitucion({ entidad_facturacion: 'Cooperadora Escolar N°1' }));
  const institucionId = inst.body.institucion_id as string;
  const sol = await ctx.request
    .post(`/api/v1/instituciones/${institucionId}/cotizaciones`)
    .set(bearer(encargado.token))
    .send({ paquete_id: null, ciclo: 'annual', jornadas: 1, items: [{ producto_id: juego, cantidad: 2 }] });
  const cotizacionId = sol.body.cotizacion_id as string;
  const emi = await ctx.request
    .post(`/api/v1/admin/cotizaciones/${cotizacionId}/emision`)
    .set(bearer(admin))
    .send({
      ciclo: 'monthly',
      jornadas: 2,
      precio: 45000,
      valida_hasta: await dia(15),
      notas: 'Incluye una jornada de capacitación docente.',
      items: [{ producto_id: juego, cantidad: 2 }],
      confirmar_flota_insuficiente: true,
      ...extra,
    });
  expect(emi.status).toBe(200);
  return { institucionId, encargado, cotizacionId, numero: sol.body.numero as number };
}

beforeAll(async () => {
  // Decisión del usuario: datos de transferencia por configuración (se leen al levantar el módulo).
  process.env.ACALUD_CBU = '0000003100000000000001';
  process.env.ACALUD_ALIAS = 'ACALUD.LUDOTECA';
  process.env.ACALUD_CUIT = '30-00000000-0';
  process.env.MP_WEBHOOK_SECRET = MP_SECRET;
  ctx = await levantarApp();
  const nivel = (await ctx.pg.query<{ id: string }>(`SELECT id FROM levels WHERE name = 'Primaria'`)).rows[0]!.id;
  juego = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, sku, price, weight_grams, stock, is_active) VALUES ('Fracciones en juego', $1, 9999, 500, 3, true) RETURNING id`,
      [`SKU-${randomUUID().slice(0, 8)}`],
    )
  ).rows[0]!.id;
  await ctx.pg.query(`INSERT INTO product_levels (product_id, level_id) VALUES ($1, $2)`, [juego, nivel]);
  admin = (await cuenta('admin')).token;
});

afterAll(async () => {
  await ctx?.detener();
  delete process.env.ACALUD_CBU;
  delete process.env.ACALUD_ALIAS;
  delete process.env.ACALUD_CUIT;
  delete process.env.MP_WEBHOOK_SECRET;
});

const ver = (e: Escenario, token = e.encargado.token) =>
  ctx.request.get(`/api/v1/instituciones/${e.institucionId}/cotizaciones/${e.cotizacionId}`).set(bearer(token));

describe('CU-18 · ver el presupuesto (pasos 1–3)', () => {
  it('lista los presupuestos enviados y vigentes de la escuela', async () => {
    const e = await presupuestoEmitido();
    const res = await ctx.request.get(`/api/v1/instituciones/${e.institucionId}/cotizaciones/por-aprobar`).set(bearer(e.encargado.token));
    expect(res.status).toBe(200);
    expect(res.body.presupuestos).toEqual([
      { id: e.cotizacionId, numero: e.numero, emitido_en: expect.any(String), valida_hasta: await dia(15), precio: 45000, ciclo: 'monthly' },
    ]);
  });

  it('resumen definitivo con PDF y datos de transferencia; sin datos internos de flota ni stock', async () => {
    const e = await presupuestoEmitido();
    const res = await ver(e);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      numero: e.numero,
      estado: 'sent',
      valida_hasta: await dia(15),
      institucion: { razon_social: 'Escuela Normal N°1', entidad_facturacion: 'Cooperadora Escolar N°1' },
      items: [{ titulo: 'Fracciones en juego', cantidad: 2 }],
      jornadas: 2,
      ciclo: 'monthly',
      precio: 45000,
      notas: 'Incluye una jornada de capacitación docente.',
      tiene_pdf: true,
      transferencia: { cbu: '0000003100000000000001', alias: 'ACALUD.LUDOTECA', cuit: '30-00000000-0', referencia: `Presupuesto #${e.numero}` },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/deposito|stock|sku|encargado/);
  });
});

describe('CU-18 · A2 presupuesto vencido', () => {
  it('al abrirlo pasa a expired, sin datos para pagar, y sale de la lista por aprobar', async () => {
    const e = await presupuestoEmitido();
    await ctx.pg.query(`UPDATE b2b_quotes SET valid_until = $2 WHERE id = $1`, [e.cotizacionId, await dia(-1)]);
    const res = await ver(e);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'expired', valida_hasta: await dia(-1), transferencia: null });
    const q = await ctx.pg.query<{ status: string }>(`SELECT status FROM b2b_quotes WHERE id = $1`, [e.cotizacionId]);
    expect(q.rows[0]!.status).toBe('expired');
    const lista = await ctx.request.get(`/api/v1/instituciones/${e.institucionId}/cotizaciones/por-aprobar`).set(bearer(e.encargado.token));
    expect(lista.body.presupuestos).toEqual([]);
  });

  it('la lista por aprobar también vence los que quedaron atrás', async () => {
    const e = await presupuestoEmitido();
    await ctx.pg.query(`UPDATE b2b_quotes SET valid_until = $2 WHERE id = $1`, [e.cotizacionId, await dia(-3)]);
    await ctx.request.get(`/api/v1/instituciones/${e.institucionId}/cotizaciones/por-aprobar`).set(bearer(e.encargado.token));
    const q = await ctx.pg.query<{ status: string }>(`SELECT status FROM b2b_quotes WHERE id = $1`, [e.cotizacionId]);
    expect(q.rows[0]!.status).toBe('expired');
  });
});

describe('CU-18 · A1 permisos', () => {
  it('docente de la escuela → 403 con el mensaje; ajeno u otra escuela → 404', async () => {
    const e = await presupuestoEmitido();
    const docente = await cuenta();
    await ctx.pg.query(
      `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at) VALUES ($1, $2, $3, 'docente', 'active', now())`,
      [e.institucionId, docente.id, docente.email],
    );
    const comoDocente = await ver(e, docente.token);
    expect(comoDocente.status).toBe(403);
    expect(comoDocente.body.detail).toBe('Solo el Encargado Institucional está habilitado para aprobar presupuestos y registrar pagos.');
    expect((await ver(e, (await cuenta()).token)).status).toBe(404);
    const otra = await presupuestoEmitido();
    const cruzada = await ctx.request.get(`/api/v1/instituciones/${e.institucionId}/cotizaciones/${otra.cotizacionId}`).set(bearer(e.encargado.token));
    expect(cruzada.status).toBe(404);
  });
});

const PDF = Buffer.from('%PDF-1.4\n% comprobante de prueba\n%%EOF\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);

function aprobar(
  e: Escenario,
  campos: { metodo?: string; acepta_comodato?: string } = {},
  archivo: { contenido: Buffer; nombre: string } | null = { contenido: PDF, nombre: 'comprobante.pdf' },
  token = e.encargado.token,
) {
  let req = ctx.request.post(`/api/v1/instituciones/${e.institucionId}/cotizaciones/${e.cotizacionId}/aprobacion`).set(bearer(token));
  const c = { metodo: 'transfer', acepta_comodato: 'true', ...campos };
  for (const [k, v] of Object.entries(c)) if (v !== undefined) req = req.field(k, v);
  if (archivo) req = req.attach('comprobante', archivo.contenido, archivo.nombre);
  return req;
}

const estadoCotizacion = async (id: string) =>
  (await ctx.pg.query<{ status: string }>(`SELECT status FROM b2b_quotes WHERE id = $1`, [id])).rows[0]!.status;

describe('CU-18 · aprobar y registrar el pago (pasos 4–11)', () => {
  it('transferencia: approved + suscripción pending_payment + primer pago pending_review con comprobante privado', async () => {
    const e = await presupuestoEmitido();
    const res = await aprobar(e);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ suscripcion_id: expect.any(String), numero: e.numero });
    expect(await estadoCotizacion(e.cotizacionId)).toBe('approved');

    const s = await ctx.pg.query<{ status: string; agreed_price: string; billing_cycle: string; institution_id: string }>(
      `SELECT status, agreed_price, billing_cycle, institution_id FROM subscriptions WHERE quote_id = $1`,
      [e.cotizacionId],
    );
    expect(s.rows).toEqual([{ status: 'pending_payment', agreed_price: '45000.00', billing_cycle: 'monthly', institution_id: e.institucionId }]);

    const p = await ctx.pg.query<{ payment_method: string; status: string; amount: string; receipt_url: string; paid_at: Date | null; period_start: string; period_end: string }>(
      `SELECT payment_method, status, amount, receipt_url, paid_at,
              to_char(period_start, 'YYYY-MM-DD') AS period_start, to_char(period_end, 'YYYY-MM-DD') AS period_end
         FROM subscription_payments WHERE subscription_id = $1`,
      [res.body.suscripcion_id],
    );
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0]).toMatchObject({ payment_method: 'transfer', status: 'pending_review', amount: '45000.00', paid_at: null, period_start: await dia(0) });
    const fin = await ctx.pg.query<{ d: string }>(`SELECT to_char($1::date + interval '1 month', 'YYYY-MM-DD') AS d`, [await dia(0)]);
    expect(p.rows[0]!.period_end).toBe(fin.rows[0]!.d);
    // RNF-02: ruta dentro del bucket privado, con la extensión del tipo REAL.
    expect(p.rows[0]!.receipt_url).toMatch(new RegExp(`^suscripciones/${e.institucionId}/${e.cotizacionId}/comprobante-\\d+\\.pdf$`));
    expect(ctx.storageMock.has(`comprobantes/${p.rows[0]!.receipt_url}`)).toBe(true);

    const audit = await ctx.pg.query<{ module: string; entity_type: string }>(
      `SELECT module, entity_type FROM audit_log WHERE action = 'quote_approved_payment_submitted' AND entity_id = $1`,
      [res.body.suscripcion_id],
    );
    expect(audit.rows).toEqual([{ module: 'b2b', entity_type: 'subscriptions' }]);
    const aviso = await ctx.pg.query(
      `SELECT 1 FROM notifications n JOIN users u ON u.id = n.recipient_user_id
        WHERE u.role = 'admin' AND n.type = 'presupuesto_aprobado' AND n.related_entity_id = $1`,
      [e.cotizacionId],
    );
    expect(aviso.rows.length).toBeGreaterThan(0);
    const correo = await ctx.pg.query<{ subject: string }>(`SELECT subject FROM outbox_emails WHERE template = 'presupuesto_aprobado' AND recipient = $1`, [e.encargado.email]);
    expect(correo.rows[0]!.subject).toBe(`Presupuesto #${e.numero} aprobado`);
  });

  it('orden de compra en PNG (aunque el nombre diga .pdf, vale el tipo real)', async () => {
    const e = await presupuestoEmitido();
    const res = await aprobar(e, { metodo: 'purchase_order' }, { contenido: PNG, nombre: 'orden.pdf' });
    expect(res.status).toBe(201);
    const p = await ctx.pg.query<{ payment_method: string; receipt_url: string }>(
      `SELECT payment_method, receipt_url FROM subscription_payments WHERE subscription_id = $1`,
      [res.body.suscripcion_id],
    );
    expect(p.rows[0]!.payment_method).toBe('purchase_order');
    expect(p.rows[0]!.receipt_url).toMatch(/\.png$/);
  });

  it('A4: sin aceptar el comodato, sin archivo, con un archivo que no es PDF/JPG/PNG o de más de 5 MB → 422 sin cambios', async () => {
    const e = await presupuestoEmitido();
    const casos: [Parameters<typeof aprobar>[1], Parameters<typeof aprobar>[2], string][] = [
      [{ acepta_comodato: 'false' }, undefined, 'Para aprobar el presupuesto tenés que aceptar las condiciones del comodato.'],
      [{}, null, 'Adjuntá el comprobante de la transferencia.'],
      [{ metodo: 'purchase_order' }, null, 'Adjuntá la orden de compra.'],
      [{}, { contenido: Buffer.from('MZ\x90\x00 ejecutable'), nombre: 'comprobante.pdf' }, 'El comprobante debe ser un PDF, JPG o PNG.'],
      [{}, { contenido: Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]), nombre: 'grande.pdf' }, 'El comprobante no puede superar los 5 MB.'],
    ];
    for (const [campos, archivo, mensaje] of casos) {
      const res = await aprobar(e, campos, archivo === undefined ? { contenido: PDF, nombre: 'c.pdf' } : archivo);
      expect(res.status, mensaje).toBe(422);
      expect(res.body.detail).toBe(mensaje);
    }
    expect((await aprobar(e, { metodo: 'efectivo' })).status).toBe(422);
    expect(await estadoCotizacion(e.cotizacionId)).toBe('sent');
    const s = await ctx.pg.query(`SELECT 1 FROM subscriptions WHERE quote_id = $1`, [e.cotizacionId]);
    expect(s.rows).toHaveLength(0);
  });

  it('A2: vencido → 409 con el mensaje literal y la cotización queda expired', async () => {
    const e = await presupuestoEmitido();
    const ayer = await dia(-1);
    await ctx.pg.query(`UPDATE b2b_quotes SET valid_until = $2 WHERE id = $1`, [e.cotizacionId, ayer]);
    const res = await aprobar(e);
    expect(res.status).toBe(409);
    expect(res.body.type).toBe('urn:acalud:problema:presupuesto-vencido');
    const [a, m, d] = ayer.split('-');
    expect(res.body.detail).toBe(`Este presupuesto venció el ${d}/${m}/${a}. Podés solicitar una actualización de cotización.`);
    expect(await estadoCotizacion(e.cotizacionId)).toBe('expired');
  });

  it('A5 / RN-18.2: doble envío y envíos simultáneos originan UNA sola suscripción', async () => {
    const e = await presupuestoEmitido();
    const [r1, r2] = await Promise.all([aprobar(e), aprobar(e)]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const perdedor = r1.status === 409 ? r1 : r2;
    expect(perdedor.body.type).toBe('urn:acalud:problema:presupuesto-ya-procesado');
    expect(perdedor.body.detail).toBe('Este presupuesto ya está aprobado: no se puede volver a procesar.');
    const s = await ctx.pg.query(`SELECT 1 FROM subscriptions WHERE quote_id = $1`, [e.cotizacionId]);
    expect(s.rows).toHaveLength(1);
    // El comprobante del intento perdedor no queda huérfano en Storage.
    const rutas = [...ctx.storageMock.keys()].filter((k) => k.startsWith('comprobantes/') && k.includes(e.cotizacionId));
    expect(rutas).toHaveLength(1);
  });

  it('A7: si falla el almacenamiento del comprobante, 503 y nada cambia', async () => {
    const e = await presupuestoEmitido();
    ctx.fallarSubidas(true);
    try {
      const res = await aprobar(e);
      expect(res.status).toBe(503);
      expect(res.body.detail).toBe('No pudimos guardar el comprobante en este momento. Intentá nuevamente.');
    } finally {
      ctx.fallarSubidas(false);
    }
    expect(await estadoCotizacion(e.cotizacionId)).toBe('sent');
    expect((await ctx.pg.query(`SELECT 1 FROM subscriptions WHERE quote_id = $1`, [e.cotizacionId])).rows).toHaveLength(0);
  });

  it('A1: un docente de la escuela no puede aprobar', async () => {
    const e = await presupuestoEmitido();
    const docente = await cuenta();
    await ctx.pg.query(
      `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at) VALUES ($1, $2, $3, 'docente', 'active', now())`,
      [e.institucionId, docente.id, docente.email],
    );
    expect((await aprobar(e, {}, undefined, docente.token)).status).toBe(403);
    expect(await estadoCotizacion(e.cotizacionId)).toBe('sent');
  });
});

describe('CU-18 · A3 el Encargado rechaza el presupuesto', () => {
  const rechazar = (e: Escenario, body: Record<string, unknown> = {}) =>
    ctx.request.post(`/api/v1/instituciones/${e.institucionId}/cotizaciones/${e.cotizacionId}/rechazo`).set(bearer(e.encargado.token)).send(body);

  it('sent → rejected sin suscripción; audita con el motivo y avisa a Acalud sin pisar las notas de Acalud', async () => {
    const e = await presupuestoEmitido();
    const res = await rechazar(e, { motivo: 'La Cooperadora no aprobó el gasto este año.' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ numero: e.numero });
    const q = await ctx.pg.query<{ status: string; admin_notes: string }>(`SELECT status, admin_notes FROM b2b_quotes WHERE id = $1`, [e.cotizacionId]);
    expect(q.rows[0]).toEqual({ status: 'rejected', admin_notes: 'Incluye una jornada de capacitación docente.' });
    expect((await ctx.pg.query(`SELECT 1 FROM subscriptions WHERE quote_id = $1`, [e.cotizacionId])).rows).toHaveLength(0);
    const audit = await ctx.pg.query<{ module: string; new_values: { motivo: string } }>(
      `SELECT module, new_values FROM audit_log WHERE action = 'b2b_quote_rejected_by_institution' AND entity_id = $1`,
      [e.cotizacionId],
    );
    expect(audit.rows[0]).toMatchObject({ module: 'b2b', new_values: { motivo: 'La Cooperadora no aprobó el gasto este año.' } });
    const aviso = await ctx.pg.query(`SELECT 1 FROM notifications WHERE type = 'presupuesto_rechazado' AND related_entity_id = $1`, [e.cotizacionId]);
    expect(aviso.rows.length).toBeGreaterThan(0);
  });

  it('motivo opcional; un presupuesto ya aprobado no se rechaza (409)', async () => {
    const e = await presupuestoEmitido();
    expect((await rechazar(e)).status).toBe(200);
    const otro = await presupuestoEmitido();
    expect((await aprobar(otro)).status).toBe(201);
    const res = await rechazar(otro);
    expect(res.status).toBe(409);
    expect(res.body.type).toBe('urn:acalud:problema:presupuesto-ya-procesado');
  });
});


describe('CU-18 · A6 pago con Mercado Pago', () => {
  const iniciar = (e: Escenario, body: Record<string, unknown> = { acepta_comodato: true }) =>
    ctx.request.post(`/api/v1/instituciones/${e.institucionId}/cotizaciones/${e.cotizacionId}/pago-mercado-pago`).set(bearer(e.encargado.token)).send(body);
  const aviso = (paymentId: string, headers = firmar(paymentId)) =>
    ctx.request.post('/api/v1/webhooks/mercadopago/b2b').query({ 'data.id': paymentId }).set(headers).send({ type: 'payment' });
  const suscripciones = async (id: string) => (await ctx.pg.query(`SELECT 1 FROM subscriptions WHERE quote_id = $1`, [id])).rows.length;

  it('iniciar exige el comodato; devuelve la URL de pago sin aprobar todavía la cotización', async () => {
    const e = await presupuestoEmitido();
    const sin = await iniciar(e, { acepta_comodato: false });
    expect(sin.status).toBe(422);
    expect(sin.body.detail).toBe('Para aprobar el presupuesto tenés que aceptar las condiciones del comodato.');
    const res = await iniciar(e);
    expect(res.status).toBe(201);
    expect(res.body.url_pago).toBe(`https://fake.mercadopago.local/checkout/${e.cotizacionId}`);
    expect(await estadoCotizacion(e.cotizacionId)).toBe('sent');
    const audit = await ctx.pg.query<{ actor_user_id: string; new_values: { comodato_aceptado: boolean } }>(
      `SELECT actor_user_id, new_values FROM audit_log WHERE action = 'quote_mp_checkout_started' AND entity_id = $1`,
      [e.cotizacionId],
    );
    expect(audit.rows[0]).toMatchObject({ actor_user_id: e.encargado.id, new_values: { comodato_aceptado: true } });
  });

  it('webhook aprobado: approved + suscripción + pago mercado_pago approved con paid_at, sin comprobante; idempotente', async () => {
    const e = await presupuestoEmitido();
    expect((await iniciar(e)).status).toBe(201);
    const paymentId = MercadoPagoFakeAdapter.paymentIdDe(e.cotizacionId);
    const res = await aviso(paymentId);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ resultado: 'approved' });
    expect(await estadoCotizacion(e.cotizacionId)).toBe('approved');
    const p = await ctx.pg.query<{ payment_method: string; status: string; receipt_url: string | null; paid_at: Date | null; sub_status: string }>(
      `SELECT sp.payment_method, sp.status, sp.receipt_url, sp.paid_at, s.status AS sub_status
         FROM subscription_payments sp JOIN subscriptions s ON s.id = sp.subscription_id WHERE s.quote_id = $1`,
      [e.cotizacionId],
    );
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0]).toMatchObject({ payment_method: 'mercado_pago', status: 'approved', receipt_url: null, sub_status: 'pending_payment' });
    expect(p.rows[0]!.paid_at).not.toBeNull();
    const ledger = await ctx.pg.query<{ result: string; subscription_payment_id: string | null }>(
      `SELECT result, subscription_payment_id FROM b2b_mp_payments WHERE payment_id = $1`,
      [paymentId],
    );
    expect(ledger.rows[0]!.result).toBe('approved');
    expect(ledger.rows[0]!.subscription_payment_id).not.toBeNull();
    const correo = await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'presupuesto_aprobado' AND recipient = $1`, [e.encargado.email]);
    expect(correo.rows).toHaveLength(1);

    // RNF-04: el mismo aviso otra vez (y en simultáneo) no duplica nada.
    const [r1, r2] = await Promise.all([aviso(paymentId), aviso(paymentId)]);
    expect([r1.body.resultado, r2.body.resultado]).toEqual(['already_processed', 'already_processed']);
    expect(await suscripciones(e.cotizacionId)).toBe(1);
  });

  it('pendiente no consume el aviso; rechazado deja la cotización en sent y se puede reintentar', async () => {
    const e = await presupuestoEmitido();
    expect((await iniciar(e)).status).toBe(201);
    const pendiente = await aviso(MercadoPagoFakeAdapter.paymentPendienteDe(e.cotizacionId));
    expect(pendiente.body).toEqual({ resultado: 'pending' });
    expect((await ctx.pg.query(`SELECT 1 FROM b2b_mp_payments WHERE quote_id = $1`, [e.cotizacionId])).rows).toHaveLength(0);

    const rechazado = await aviso(MercadoPagoFakeAdapter.paymentRechazadoDe(e.cotizacionId));
    expect(rechazado.body).toEqual({ resultado: 'rejected' });
    expect(await estadoCotizacion(e.cotizacionId)).toBe('sent');
    expect(await suscripciones(e.cotizacionId)).toBe(0);

    expect((await aviso(MercadoPagoFakeAdapter.paymentIdDe(e.cotizacionId))).body).toEqual({ resultado: 'approved' });
    expect(await suscripciones(e.cotizacionId)).toBe(1);
  });

  it('monto distinto o cotización ya no aprobable: no se aprueba en silencio, se avisa a Acalud', async () => {
    // Sin iniciar el pago, el fake no conoce el monto (0) → no coincide con el acordado.
    const e = await presupuestoEmitido();
    expect((await aviso(MercadoPagoFakeAdapter.paymentIdDe(e.cotizacionId))).body).toEqual({ resultado: 'amount_mismatch' });
    expect(await estadoCotizacion(e.cotizacionId)).toBe('sent');

    // Pagó por MP después de haberlo aprobado por transferencia.
    const otro = await presupuestoEmitido();
    expect((await iniciar(otro)).status).toBe(201);
    expect((await aprobar(otro)).status).toBe(201);
    expect((await aviso(MercadoPagoFakeAdapter.paymentIdDe(otro.cotizacionId))).body).toEqual({ resultado: 'not_approvable' });
    expect(await suscripciones(otro.cotizacionId)).toBe(1);
    const alerta = await ctx.pg.query(`SELECT 1 FROM notifications WHERE type = 'pago_b2b_a_revisar' AND related_entity_id = $1`, [otro.cotizacionId]);
    expect(alerta.rows.length).toBeGreaterThan(0);
  });

  it('firma inválida → 401 y no toca nada', async () => {
    const e = await presupuestoEmitido();
    const paymentId = MercadoPagoFakeAdapter.paymentIdDe(e.cotizacionId);
    expect((await aviso(paymentId, firmar(paymentId, 'otro-secreto'))).status).toBe(401);
    expect(await estadoCotizacion(e.cotizacionId)).toBe('sent');
  });
});
