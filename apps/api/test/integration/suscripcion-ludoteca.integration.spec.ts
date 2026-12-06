import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-37 (v2) · Ver Cotizaciones, Suscripción y Pagos B2B — Encargado, app real + PostgreSQL real.
const PW = 'Correcta-bateria-caballo-grapa9';
const PDF = Buffer.from('%PDF-1.4\n% comprobante\n%%EOF\n');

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

interface Escuela {
  id: string;
  encargado: Awaited<ReturnType<typeof cuenta>>;
}

async function escuela(encargado?: Escuela['encargado'], nombre = 'Escuela Normal N°1'): Promise<Escuela> {
  const e = encargado ?? (await cuenta());
  const inst = await ctx.request.post('/api/v1/instituciones').set(bearer(e.token)).send(cuerpoInstitucion({ nombre_legal: nombre }));
  expect(inst.status).toBe(201);
  return { id: inst.body.institucion_id as string, encargado: e };
}

/** CU-17 + CU-33 + CU-18 (transferencia): la escuela queda con suscripción pending_payment. */
async function suscripta(): Promise<Escuela & { cotizacionId: string; suscripcionId: string; numero: number }> {
  const e = await escuela();
  const sol = await ctx.request
    .post(`/api/v1/instituciones/${e.id}/cotizaciones`)
    .set(bearer(e.encargado.token))
    .send({ paquete_id: null, ciclo: 'monthly', jornadas: 0, items: [{ producto_id: juego, cantidad: 2 }] });
  const cotizacionId = sol.body.cotizacion_id as string;
  const emi = await ctx.request
    .post(`/api/v1/admin/cotizaciones/${cotizacionId}/emision`)
    .set(bearer(admin))
    .send({ ciclo: 'monthly', jornadas: 0, precio: 30000, valida_hasta: await dia(10), items: [{ producto_id: juego, cantidad: 2 }], confirmar_flota_insuficiente: true });
  expect(emi.status).toBe(200);
  const apr = await ctx.request
    .post(`/api/v1/instituciones/${e.id}/cotizaciones/${cotizacionId}/aprobacion`)
    .set(bearer(e.encargado.token))
    .field('metodo', 'transfer')
    .field('acepta_comodato', 'true')
    .attach('comprobante', PDF, 'c.pdf');
  expect(apr.status).toBe(201);
  return { ...e, cotizacionId, suscripcionId: apr.body.suscripcion_id as string, numero: sol.body.numero as number };
}

/** Simula CU-34: pago inicial aprobado y suscripción activa desde hoy, próximo vencimiento en +1 mes. */
async function activar(suscripcionId: string): Promise<string> {
  const hoy = await dia(0);
  await ctx.pg.query(`UPDATE subscription_payments SET status = 'approved', paid_at = now() WHERE subscription_id = $1`, [suscripcionId]);
  const r = await ctx.pg.query<{ proximo: string }>(
    `UPDATE subscriptions SET status = 'active', start_date = $2::date, next_billing_date = ($2::date + interval '1 month')::date
      WHERE id = $1 RETURNING to_char(next_billing_date, 'YYYY-MM-DD') AS proximo`,
    [suscripcionId, hoy],
  );
  return r.rows[0]!.proximo;
}

beforeAll(async () => {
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
});

const ver = (e: Escuela, token = e.encargado.token) => ctx.request.get(`/api/v1/instituciones/${e.id}/ludoteca`).set(bearer(token));

describe('CU-37 · ver suscripción, cotizaciones y pagos (pasos 1–3)', () => {
  it('A2: escuela sin cotizaciones ni suscripción → bloques vacíos', async () => {
    const e = await escuela();
    const res = await ver(e);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ suscripcion: null, puede_informar_renovacion: false, cotizaciones: [], pagos: [], transferencia: null });
  });

  it('pending_payment: muestra la suscripción, la cotización aprobada y el pago en revisión; no admite renovar (A6)', async () => {
    const e = await suscripta();
    const res = await ver(e);
    expect(res.status).toBe(200);
    expect(res.body.suscripcion).toEqual({ id: e.suscripcionId, estado: 'pending_payment', ciclo: 'monthly', precio: 30000, inicio: null, proximo_vencimiento: null, numero_presupuesto: e.numero });
    expect(res.body.transferencia).toBeNull(); // nada para pagar todavía
    expect(res.body.puede_informar_renovacion).toBe(false);
    expect(res.body.cotizaciones).toEqual([
      expect.objectContaining({ id: e.cotizacionId, numero: e.numero, estado: 'approved', precio: 30000, tiene_pdf: true, valida_hasta: await dia(10) }),
    ]);
    expect(res.body.pagos).toEqual([
      expect.objectContaining({ metodo: 'transfer', estado: 'pending_review', importe: 30000, tiene_comprobante: true, reemplazable: false, motivo_rechazo: null, acreditado_en: null }),
    ]);
    // RN-01: sin precios minoristas ni stock.
    expect(JSON.stringify(res.body)).not.toMatch(/stock|price"|precio_minorista/);
  });

  it('active: se puede informar la renovación hasta que haya un comprobante vigente para el próximo período', async () => {
    const e = await suscripta();
    const proximo = await activar(e.suscripcionId);
    let res = await ver(e);
    expect(res.body.suscripcion).toMatchObject({ estado: 'active', inicio: await dia(0), proximo_vencimiento: proximo });
    expect(res.body.puede_informar_renovacion).toBe(true);
    // Paso 5: datos para transferir con la referencia de la suscripción (CBU/alias sin configurar → null).
    expect(res.body.transferencia).toEqual({ cbu: null, alias: null, cuit: null, referencia: `Suscripción · Presupuesto #${e.numero}` });
    await ctx.pg.query(
      `INSERT INTO subscription_payments (subscription_id, period_start, period_end, amount, payment_method, receipt_url, status)
       VALUES ($1, $2::date, ($2::date + interval '1 month')::date, 30000, 'transfer', 'x/y.pdf', 'pending_review')`,
      [e.suscripcionId, proximo],
    );
    res = await ver(e);
    expect(res.body.puede_informar_renovacion).toBe(false);
  });

  it('A5: un comprobante rechazado se muestra con su motivo y como reemplazable', async () => {
    const e = await suscripta();
    await ctx.pg.query(
      `UPDATE subscription_payments SET status = 'rejected', rejection_reason = 'El comprobante no es legible.' WHERE subscription_id = $1`,
      [e.suscripcionId],
    );
    const res = await ver(e);
    expect(res.body.pagos[0]).toMatchObject({ estado: 'rejected', motivo_rechazo: 'El comprobante no es legible.', reemplazable: true });
  });

  it('A1 / RN-37.5: docente de la escuela → 403 con el mensaje; ajeno → 404', async () => {
    const e = await suscripta();
    const docente = await cuenta();
    await ctx.pg.query(
      `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at) VALUES ($1, $2, $3, 'docente', 'active', now())`,
      [e.id, docente.id, docente.email],
    );
    const res = await ver(e, docente.token);
    expect(res.status).toBe(403);
    expect(res.body.detail).toBe('Solo el Encargado Institucional puede consultar la suscripción y los pagos.');
    expect((await ver(e, (await cuenta()).token)).status).toBe(404);
  });

  it('A7: lista solo las escuelas donde soy Encargado activo, y cada vista trae solo sus datos', async () => {
    const yo = await cuenta();
    const sufijo = randomUUID().slice(0, 6);
    const a = await escuela(yo, `Escuela A ${sufijo}`);
    const b = await escuela(yo, `Escuela B ${sufijo}`);
    const ajena = await escuela(undefined, `Escuela C ${sufijo}`);
    // Docente en una tercera escuela: no aparece en el selector.
    await ctx.pg.query(
      `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at) VALUES ($1, $2, $3, 'docente', 'active', now())`,
      [ajena.id, yo.id, yo.email],
    );
    const res = await ctx.request.get('/api/v1/instituciones/mine/encargado').set(bearer(yo.token));
    expect(res.status).toBe(200);
    expect(res.body.escuelas).toEqual([
      { id: a.id, nombre: `Escuela A ${sufijo}` },
      { id: b.id, nombre: `Escuela B ${sufijo}` },
    ]);
  });
});

describe('CU-37 · visor seguro del comprobante', () => {
  it('enlace firmado del bucket privado; pago ajeno → 404', async () => {
    const e = await suscripta();
    const pago = (await ver(e)).body.pagos[0] as { id: string };
    const ruta = (await ctx.pg.query<{ receipt_url: string }>(`SELECT receipt_url FROM subscription_payments WHERE id = $1`, [pago.id])).rows[0]!.receipt_url;
    const res = await ctx.request.get(`/api/v1/instituciones/${e.id}/suscripcion/pagos/${pago.id}/comprobante`).set(bearer(e.encargado.token));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ url: `https://mock-storage.com/comprobantes/${ruta}?token=mock&exp=300`, expira_en_segundos: 300 });

    const otra = await suscripta();
    const cruzado = await ctx.request.get(`/api/v1/instituciones/${otra.id}/suscripcion/pagos/${pago.id}/comprobante`).set(bearer(otra.encargado.token));
    expect(cruzado.status).toBe(404);
  });

  it('un pago sin archivo (Mercado Pago) → 404 con el motivo', async () => {
    const e = await suscripta();
    await ctx.pg.query(`UPDATE subscription_payments SET receipt_url = NULL, payment_method = 'mercado_pago' WHERE subscription_id = $1`, [e.suscripcionId]);
    const pago = (await ver(e)).body.pagos[0] as { id: string; tiene_comprobante: boolean };
    expect(pago.tiene_comprobante).toBe(false);
    const res = await ctx.request.get(`/api/v1/instituciones/${e.id}/suscripcion/pagos/${pago.id}/comprobante`).set(bearer(e.encargado.token));
    expect(res.status).toBe(404);
    expect(res.body.detail).toBe('Este pago no tiene un comprobante adjunto.');
  });
});

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);

function informar(
  e: Escuela,
  campos: { metodo?: string; reemplaza_pago_id?: string } = {},
  archivo: { contenido: Buffer; nombre: string } | null = { contenido: PDF, nombre: 'renovacion.pdf' },
  token = e.encargado.token,
) {
  let req = ctx.request.post(`/api/v1/instituciones/${e.id}/suscripcion/pagos`).set(bearer(token));
  for (const [k, v] of Object.entries({ metodo: 'transfer', ...campos })) if (v !== undefined) req = req.field(k, v);
  if (archivo) req = req.attach('comprobante', archivo.contenido, archivo.nombre);
  return req;
}

const pagosDe = async (suscripcionId: string) =>
  (
    await ctx.pg.query<{ status: string; period_start: string; period_end: string; amount: string; payment_method: string }>(
      `SELECT status, to_char(period_start, 'YYYY-MM-DD') AS period_start, to_char(period_end, 'YYYY-MM-DD') AS period_end, amount, payment_method
         FROM subscription_payments WHERE subscription_id = $1 ORDER BY created_at`,
      [suscripcionId],
    )
  ).rows;

describe('CU-37 · informar el pago de renovación (pasos 4–10)', () => {
  it('active: crea el pago del próximo período en revisión; audita, avisa a Acalud y no cambia la suscripción', async () => {
    const e = await suscripta();
    const proximo = await activar(e.suscripcionId);
    const res = await informar(e, { metodo: 'purchase_order' }, { contenido: PNG, nombre: 'oc.png' });
    expect(res.status).toBe(201);
    const fin = (await ctx.pg.query<{ d: string }>(`SELECT to_char($1::date + interval '1 month', 'YYYY-MM-DD') AS d`, [proximo])).rows[0]!.d;
    expect(res.body).toEqual({ pago_id: expect.any(String), periodo_inicio: proximo, periodo_fin: fin });
    const pagos = await pagosDe(e.suscripcionId);
    expect(pagos[1]).toEqual({ status: 'pending_review', period_start: proximo, period_end: fin, amount: '30000.00', payment_method: 'purchase_order' });

    const s = await ctx.pg.query<{ status: string; next_billing_date: string }>(
      `SELECT status, to_char(next_billing_date, 'YYYY-MM-DD') AS next_billing_date FROM subscriptions WHERE id = $1`,
      [e.suscripcionId],
    );
    expect(s.rows[0]).toEqual({ status: 'active', next_billing_date: proximo }); // RN-37.4
    const audit = await ctx.pg.query<{ module: string; entity_type: string }>(
      `SELECT module, entity_type FROM audit_log WHERE action = 'renewal_payment_submitted' AND entity_id = $1`,
      [res.body.pago_id],
    );
    expect(audit.rows).toEqual([{ module: 'b2b', entity_type: 'subscription_payments' }]);
    expect((await ctx.pg.query(`SELECT 1 FROM notifications WHERE type = 'pago_b2b_informado' AND related_entity_id = $1`, [e.suscripcionId])).rows.length).toBeGreaterThan(0);
    expect((await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'pago_b2b_informado' AND recipient = $1`, [e.encargado.email])).rows).toHaveLength(1);
    expect((await ver(e)).body.puede_informar_renovacion).toBe(false);
  });

  it('A4 / RN-37.2: doble envío y envíos simultáneos dejan UN solo comprobante del período', async () => {
    const e = await suscripta();
    await activar(e.suscripcionId);
    const [r1, r2] = await Promise.all([informar(e), informar(e)]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const perdedor = r1.status === 409 ? r1 : r2;
    expect(perdedor.body.type).toBe('urn:acalud:problema:comprobante-ya-informado');
    expect(perdedor.body.detail).toBe('Ya informaste un comprobante para este período y está en revisión.');
    expect(await pagosDe(e.suscripcionId)).toHaveLength(2);
  });

  it('A6: en pending_payment no se informa una renovación', async () => {
    const e = await suscripta();
    const res = await informar(e);
    expect(res.status).toBe(409);
    expect(res.body.detail).toBe('Tu suscripción está esperando la validación del pago inicial por Acalud: todavía no corresponde informar una renovación.');
    const sin = await escuela();
    expect((await informar(sin)).body.detail).toBe('Tu institución no tiene una suscripción.');
  });

  it('A3: sin archivo, con un tipo no permitido o un medio inválido → 422', async () => {
    const e = await suscripta();
    await activar(e.suscripcionId);
    expect((await informar(e, {}, null)).body.detail).toBe('Adjuntá el comprobante de la transferencia.');
    expect((await informar(e, {}, { contenido: Buffer.from('MZ ejecutable'), nombre: 'x.pdf' })).body.detail).toBe('El comprobante debe ser un PDF, JPG o PNG.');
    expect((await informar(e, { metodo: 'mercado_pago' })).status).toBe(422); // N1: renovaciones sin MP
    expect(await pagosDe(e.suscripcionId)).toHaveLength(1);
  });
});

describe('CU-37 · A5 reemplazar un comprobante rechazado', () => {
  it('pago inicial rechazado en pending_payment: nuevo comprobante del mismo período; el rechazado queda', async () => {
    const e = await suscripta();
    await ctx.pg.query(`UPDATE subscription_payments SET status = 'rejected', rejection_reason = 'Ilegible' WHERE subscription_id = $1`, [e.suscripcionId]);
    const rechazado = (await ver(e)).body.pagos[0] as { id: string; periodo_inicio: string };
    const res = await informar(e, { reemplaza_pago_id: rechazado.id });
    expect(res.status).toBe(201);
    expect(res.body.periodo_inicio).toBe(rechazado.periodo_inicio);
    const pagos = await pagosDe(e.suscripcionId);
    expect(pagos.map((p) => p.status)).toEqual(['rejected', 'pending_review']); // RN-37.3
    expect(pagos[1]!.period_end).toBe(pagos[0]!.period_end);
    const s = await ctx.pg.query<{ status: string }>(`SELECT status FROM subscriptions WHERE id = $1`, [e.suscripcionId]);
    expect(s.rows[0]!.status).toBe('pending_payment');
    // Ya no es reemplazable, y un segundo reemplazo choca con el vigente (A4).
    expect(((await ver(e)).body.pagos as { id: string; reemplazable: boolean }[]).find((p) => p.id === rechazado.id)!.reemplazable).toBe(false);
    expect((await informar(e, { reemplaza_pago_id: rechazado.id })).status).toBe(409);
  });

  it('solo se reemplaza un rechazado (409); un pago de otra escuela → 404', async () => {
    const e = await suscripta();
    const vigente = (await ver(e)).body.pagos[0] as { id: string };
    const res = await informar(e, { reemplaza_pago_id: vigente.id });
    expect(res.status).toBe(409);
    expect(res.body.detail).toBe('Solo se puede reemplazar un comprobante rechazado.');
    const otra = await suscripta();
    expect((await informar(otra, { reemplaza_pago_id: vigente.id })).status).toBe(404);
  });

  it('A8: si falla el almacenamiento, 503 y no se registra nada', async () => {
    const e = await suscripta();
    await activar(e.suscripcionId);
    ctx.fallarSubidas(true);
    try {
      expect((await informar(e)).status).toBe(503);
    } finally {
      ctx.fallarSubidas(false);
    }
    expect(await pagosDe(e.suscripcionId)).toHaveLength(1);
  });
});
