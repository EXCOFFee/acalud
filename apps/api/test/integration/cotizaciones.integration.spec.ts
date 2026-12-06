import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-17 (v2) · Solicitar Cotización de Suscripción B2B, contra la app real + PostgreSQL real.
const PW = 'Correcta-bateria-caballo-grapa9';

let ctx: CtxApp;
let nivel: Record<string, string>;
let juegoPrimaria: string;
let juegoPrimaria2: string;
let juegoSecundaria: string;
let juegoInactivo: string;
let paquetePrimaria: string;
let paqueteSecundaria: string;
let adminId: string;

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function cuenta(rol: 'buyer' | 'admin' = 'buyer'): Promise<{ token: string; email: string; id: string }> {
  const email = `${randomUUID()}@escuela.edu.ar`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Elena Encargada', acepta_terminos: true });
  await ctx.pg.query(`UPDATE users SET email_verified = true, role = $2 WHERE email = $1`, [email, rol]);
  const token = (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
  const id = (await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email])).rows[0]!.id;
  return { token, email, id };
}

async function juego(nombre: string, niveles: string[], activo = true): Promise<string> {
  const id = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, price, weight_grams, stock, is_active) VALUES ($1, 9999, 500, 7, $2) RETURNING id`,
      [nombre, activo],
    )
  ).rows[0]!.id;
  for (const n of niveles) await ctx.pg.query(`INSERT INTO product_levels (product_id, level_id) VALUES ($1, $2)`, [id, nivel[n]]);
  return id;
}

async function paquete(nombre: string, n: string, items: [string, number][]): Promise<string> {
  const id = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO ludoteca_packages (name, description, target_level_id, base_monthly_price, base_annual_price, included_workshops_qty)
       VALUES ($1, 'Paquete orientativo', $2, 45000, 480000, 2) RETURNING id`,
      [nombre, nivel[n]],
    )
  ).rows[0]!.id;
  for (const [p, c] of items) await ctx.pg.query(`INSERT INTO ludoteca_package_items (package_id, product_id, quantity) VALUES ($1, $2, $3)`, [id, p, c]);
  return id;
}

/** Escuela de Primaria con su encargado. */
async function escuela(niveles = ['Primaria']): Promise<{ id: string; encargado: Awaited<ReturnType<typeof cuenta>> }> {
  const encargado = await cuenta();
  const res = await ctx.request.post('/api/v1/instituciones').set(bearer(encargado.token)).send(cuerpoInstitucion({ niveles }));
  expect(res.status).toBe(201);
  return { id: res.body.institucion_id as string, encargado };
}

beforeAll(async () => {
  ctx = await levantarApp();
  const niveles = await ctx.pg.query<{ id: string; name: string }>(`SELECT id, name FROM levels`);
  nivel = Object.fromEntries(niveles.rows.map((n) => [n.name, n.id]));
  juegoPrimaria = await juego('Fracciones', ['Primaria']);
  juegoPrimaria2 = await juego('Geometría', ['Primaria', 'Secundaria']);
  juegoSecundaria = await juego('Álgebra', ['Secundaria']);
  juegoInactivo = await juego('Descontinuado', ['Primaria'], false);
  paquetePrimaria = await paquete('Ludoteca Primaria', 'Primaria', [
    [juegoPrimaria, 3],
    [juegoPrimaria2, 2],
  ]);
  paqueteSecundaria = await paquete('Ludoteca Secundaria', 'Secundaria', [[juegoSecundaria, 4]]);
  adminId = (await cuenta('admin')).id;
});

afterAll(async () => {
  await ctx?.detener();
});

const opciones = (token: string, id: string) => ctx.request.get(`/api/v1/instituciones/${id}/cotizaciones/opciones`).set(bearer(token));
const solicitar = (token: string, id: string, body: Record<string, unknown>) =>
  ctx.request.post(`/api/v1/instituciones/${id}/cotizaciones`).set(bearer(token)).send(body);

const aMedida = (extra: Record<string, unknown> = {}) => ({
  paquete_id: null,
  ciclo: 'annual',
  jornadas: 1,
  items: [{ producto_id: juegoPrimaria, cantidad: 2 }],
  ...extra,
});

describe('CU-17 · opciones de la solicitud (pasos 1–5, A2)', () => {
  it('paquetes y catálogo solo de los niveles de la escuela, sin precios minoristas (RN-01)', async () => {
    const { id, encargado } = await escuela();
    const res = await opciones(encargado.token, id);
    expect(res.status).toBe(200);
    expect(res.body.paquetes.map((p: { id: string }) => p.id)).toEqual([paquetePrimaria]);
    expect(res.body.paquetes[0]).toMatchObject({ precio_mensual_orientativo: 45000, precio_anual_orientativo: 480000, jornadas_incluidas: 2 });
    const titulos = res.body.catalogo.map((j: { titulo: string }) => j.titulo);
    expect(titulos).toEqual(['Fracciones', 'Geometría']); // ni Álgebra (Secundaria) ni el inactivo
    expect(JSON.stringify(res.body.catalogo)).not.toMatch(/precio|price|stock/);
    expect(res.body.datos_administrativos).toMatchObject({ razon_social: 'Escuela Normal N°1' });
    expect(res.body.en_curso).toBeNull();
  });

  it('A1: un docente de la escuela recibe 403 con el mensaje del CU; un ajeno, 404', async () => {
    const { id } = await escuela();
    const docente = await cuenta();
    await ctx.pg.query(
      `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at)
       VALUES ($1, $2, $3, 'docente', 'active', now())`,
      [id, docente.id, docente.email],
    );
    const res = await opciones(docente.token, id);
    expect(res.status).toBe(403);
    expect(res.body.detail).toBe('Solo el Encargado Institucional puede solicitar cotizaciones de suscripción.');
    expect((await opciones((await cuenta()).token, id)).status).toBe(404);
  });
});

describe('CU-17 · enviar la solicitud (pasos 6–11)', () => {
  it('a medida (A2): cotización requested sin precio ni vigencia, ítems, auditoría, aviso a Acalud y acuse', async () => {
    const { id, encargado } = await escuela();
    const res = await solicitar(encargado.token, id, aMedida({ items: [{ producto_id: juegoPrimaria, cantidad: 2 }, { producto_id: juegoPrimaria2, cantidad: 1 }] }));
    expect(res.status).toBe(201);
    const { cotizacion_id, numero } = res.body as { cotizacion_id: string; numero: number };
    expect(numero).toBeGreaterThan(0);

    const q = await ctx.pg.query<{ status: string; custom_price: string | null; valid_until: Date | null; base_package_id: string | null; billing_cycle: string; custom_workshops_qty: number }>(
      `SELECT status, custom_price, valid_until, base_package_id, billing_cycle, custom_workshops_qty FROM b2b_quotes WHERE id = $1`,
      [cotizacion_id],
    );
    expect(q.rows[0]).toEqual({ status: 'requested', custom_price: null, valid_until: null, base_package_id: null, billing_cycle: 'annual', custom_workshops_qty: 1 });
    const items = await ctx.pg.query(`SELECT 1 FROM b2b_quote_items WHERE quote_id = $1`, [cotizacion_id]);
    expect(items.rows).toHaveLength(2);
    const audit = await ctx.pg.query<{ module: string }>(`SELECT module FROM audit_log WHERE action = 'quote_requested' AND entity_id = $1`, [cotizacion_id]);
    expect(audit.rows).toEqual([{ module: 'b2b' }]);
    const aviso = await ctx.pg.query(`SELECT 1 FROM notifications WHERE recipient_user_id = $1 AND type = 'cotizacion_solicitada' AND related_entity_id = $2`, [adminId, cotizacion_id]);
    expect(aviso.rows).toHaveLength(1);
    const acuse = await ctx.pg.query<{ subject: string }>(`SELECT subject FROM outbox_emails WHERE template = 'cotizacion_solicitada' AND recipient = $1`, [encargado.email]);
    expect(acuse.rows[0]!.subject).toBe(`Recibimos tu solicitud de cotización #${numero}`);
  });

  it('desde un paquete base: guarda el paquete de partida; un paquete de otro nivel → 422', async () => {
    const { id, encargado } = await escuela();
    const res = await solicitar(encargado.token, id, aMedida({ paquete_id: paquetePrimaria, ciclo: 'monthly', jornadas: 2 }));
    expect(res.status).toBe(201);
    const q = await ctx.pg.query<{ base_package_id: string }>(`SELECT base_package_id FROM b2b_quotes WHERE id = $1`, [res.body.cotizacion_id]);
    expect(q.rows[0]!.base_package_id).toBe(paquetePrimaria);

    const otra = await escuela();
    const incompatible = await solicitar(otra.encargado.token, otra.id, aMedida({ paquete_id: paqueteSecundaria }));
    expect(incompatible.status).toBe(422);
  });

  it('A3 / RN-17.2: solicitud vacía, cantidades o jornadas inválidas, sin ciclo o juego repetido → 422', async () => {
    const { id, encargado } = await escuela();
    for (const extra of [
      { items: [] },
      { items: [{ producto_id: juegoPrimaria, cantidad: 0 }] },
      { jornadas: -1 },
      { jornadas: 1.5 },
      { ciclo: undefined },
      { items: [{ producto_id: juegoPrimaria, cantidad: 1 }, { producto_id: juegoPrimaria, cantidad: 2 }] },
    ]) {
      const res = await solicitar(encargado.token, id, aMedida(extra));
      expect(res.status, JSON.stringify(extra)).toBe(422);
    }
  });

  it('A4: un juego que pasó a inactivo se rechaza nombrándolo', async () => {
    const { id, encargado } = await escuela();
    const res = await solicitar(encargado.token, id, aMedida({ items: [{ producto_id: juegoInactivo, cantidad: 1 }] }));
    expect(res.status).toBe(422);
    expect(res.body.detail).toContain('Descontinuado');
  });

  it('A5: con una solicitud en curso pide confirmar; confirmada, genera otra con número mayor', async () => {
    const { id, encargado } = await escuela();
    const primera = await solicitar(encargado.token, id, aMedida());
    const n = primera.body.numero as number;

    const segunda = await solicitar(encargado.token, id, aMedida());
    expect(segunda.status).toBe(409);
    expect(segunda.body.type).toBe('urn:acalud:problema:cotizacion-en-curso');
    expect(segunda.body.detail).toBe(`Tu institución ya tiene una solicitud en curso #${n}. ¿Deseás generar una nueva de todas formas?`);
    expect((await opciones(encargado.token, id)).body.en_curso).toEqual({ numero: n });

    const confirmada = await solicitar(encargado.token, id, aMedida({ confirmar_aunque_haya_en_curso: true }));
    expect(confirmada.status).toBe(201);
    expect(confirmada.body.numero).toBeGreaterThan(n);
  });
});
