import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-37 (v2) · Ver Cotizaciones, Suscripción y Pagos B2B — Encargado, app real + PostgreSQL real.
const PW = 'correcta-bateria-caballo-grapa';
const PDF = Buffer.from('%PDF-1.4\n% comprobante\n%%EOF\n');

let ctx: CtxApp;
let admin: string;
let juego: string;

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function cuenta(rol: 'docente' | 'admin' = 'docente'): Promise<{ token: string; email: string; id: string }> {
  const email = `${randomUUID()}@escuela.edu.ar`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, nombre: 'Elena', apellido: 'Encargada' });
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
    expect(res.body).toEqual({ suscripcion: null, puede_informar_renovacion: false, cotizaciones: [], pagos: [] });
  });

  it('pending_payment: muestra la suscripción, la cotización aprobada y el pago en revisión; no admite renovar (A6)', async () => {
    const e = await suscripta();
    const res = await ver(e);
    expect(res.status).toBe(200);
    expect(res.body.suscripcion).toEqual({ id: e.suscripcionId, estado: 'pending_payment', ciclo: 'monthly', precio: 30000, inicio: null, proximo_vencimiento: null });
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
