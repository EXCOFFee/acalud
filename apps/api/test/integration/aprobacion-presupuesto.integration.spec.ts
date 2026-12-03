import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-18 (v2) · Aprobar Presupuesto y Registrar Pago B2B — lado Encargado, app real + PostgreSQL real.
const PW = 'correcta-bateria-caballo-grapa';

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
