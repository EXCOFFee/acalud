import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-33 (v2) · Personalizar y Emitir Presupuesto Formal B2B — lado Backoffice, app real + PostgreSQL real.
const PW = 'correcta-bateria-caballo-grapa';

let ctx: CtxApp;
let nivel: Record<string, string>;
let admin: string;
let juegoA: string;
let juegoB: string;
let paquete: string;

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function cuenta(rol: 'docente' | 'admin' = 'docente'): Promise<{ token: string; email: string }> {
  const email = `${randomUUID()}@escuela.edu.ar`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, nombre: 'Elena', apellido: 'Encargada' });
  await ctx.pg.query(`UPDATE users SET email_verified = true, role = $2 WHERE email = $1`, [email, rol]);
  const token = (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
  return { token, email };
}

async function juego(nombre: string, stock: number): Promise<string> {
  const id = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, sku, price, weight_grams, stock, is_active) VALUES ($1, $2, 9999, 500, $3, true) RETURNING id`,
      [nombre, `SKU-${randomUUID().slice(0, 8)}`, stock],
    )
  ).rows[0]!.id;
  await ctx.pg.query(`INSERT INTO product_levels (product_id, level_id) VALUES ($1, $2)`, [id, nivel['Primaria']]);
  return id;
}

/** Ejemplares de flota de un juego con la ubicación/estado dados (A2: solo cuentan warehouse + intact). */
async function copias(productoId: string, n: number, condicion = 'intact'): Promise<void> {
  for (let i = 0; i < n; i++) {
    await ctx.pg.query(`INSERT INTO physical_copies (product_id, asset_code, condition_status) VALUES ($1, $2, $3)`, [
      productoId,
      `AC-${randomUUID()}`,
      condicion,
    ]);
  }
}

/** Escuela con nombre único + una solicitud (CU-17) desde el paquete base. */
async function solicitud(nombre: string): Promise<{ cotizacionId: string; numero: number; email: string }> {
  const encargado = await cuenta();
  const inst = await ctx.request
    .post('/api/v1/instituciones')
    .set(bearer(encargado.token))
    .send(cuerpoInstitucion({ nombre_legal: nombre }));
  expect(inst.status).toBe(201);
  const res = await ctx.request
    .post(`/api/v1/instituciones/${inst.body.institucion_id}/cotizaciones`)
    .set(bearer(encargado.token))
    .send({
      paquete_id: paquete,
      ciclo: 'annual',
      jornadas: 2,
      items: [
        { producto_id: juegoA, cantidad: 5 },
        { producto_id: juegoB, cantidad: 1 },
      ],
    });
  expect(res.status).toBe(201);
  return { cotizacionId: res.body.cotizacion_id, numero: res.body.numero, email: encargado.email };
}

beforeAll(async () => {
  ctx = await levantarApp();
  const niveles = await ctx.pg.query<{ id: string; name: string }>(`SELECT id, name FROM levels`);
  nivel = Object.fromEntries(niveles.rows.map((n) => [n.name, n.id]));
  juegoA = await juego('Fracciones en juego', 12);
  juegoB = await juego('Geometría viva', 0);
  await copias(juegoA, 3); // 3 en depósito e intactas
  await copias(juegoA, 2, 'damaged'); // no cuentan
  await copias(juegoB, 4);
  paquete = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO ludoteca_packages (name, description, target_level_id, base_monthly_price, base_annual_price, included_workshops_qty)
       VALUES ('Ludoteca Primaria', 'Paquete orientativo', $1, 45000, 480000, 2) RETURNING id`,
      [nivel['Primaria']],
    )
  ).rows[0]!.id;
  admin = (await cuenta('admin')).token;
});

afterAll(async () => {
  await ctx?.detener();
});

const bandeja = (token: string, query: Record<string, string | number> = {}) =>
  ctx.request.get('/api/v1/admin/cotizaciones').query(query).set(bearer(token));

describe('CU-33 · bandeja de cotizaciones (pasos 1–3, A1)', () => {
  it('lista con filtros por estado e institución, las solicitadas primero', async () => {
    const sufijo = randomUUID().slice(0, 8);
    const a = await solicitud(`Escuela Bandeja ${sufijo} A`);
    const b = await solicitud(`Escuela Bandeja ${sufijo} B`);
    // Una de las dos ya fue rechazada: debe ir después de las 'requested'.
    await ctx.pg.query(`UPDATE b2b_quotes SET status = 'rejected', admin_notes = 'Fuera de zona' WHERE id = $1`, [b.cotizacionId]);

    const res = await bandeja(admin, { institucion: `Bandeja ${sufijo}` });
    expect(res.status).toBe(200);
    expect(res.body.paginacion.total).toBe(2);
    expect(res.body.datos.map((f: { numero: number }) => f.numero)).toEqual([a.numero, b.numero]);
    expect(res.body.datos[0]).toMatchObject({
      institucion: `Escuela Bandeja ${sufijo} A`,
      estado: 'requested',
      ciclo: 'annual',
      juegos: 2,
      precio: null,
      valida_hasta: null,
    });

    const soloRechazadas = await bandeja(admin, { institucion: `Bandeja ${sufijo}`, estado: 'rejected' });
    expect(soloRechazadas.body.datos.map((f: { id: string }) => f.id)).toEqual([b.cotizacionId]);

    const hoy = new Date().toISOString().slice(0, 10);
    const porFecha = await bandeja(admin, { institucion: `Bandeja ${sufijo}`, desde: hoy, hasta: hoy });
    expect(porFecha.body.paginacion.total).toBe(2);
    const futuro = await bandeja(admin, { institucion: `Bandeja ${sufijo}`, desde: '2999-01-01' });
    expect(futuro.body.paginacion.total).toBe(0);
  });

  it('A1: un usuario sin rol admin no entra (403) y sin sesión, 401', async () => {
    expect((await bandeja((await cuenta()).token)).status).toBe(403);
    expect((await ctx.request.get('/api/v1/admin/cotizaciones')).status).toBe(401);
  });

  it('filtros inválidos → 422', async () => {
    expect((await bandeja(admin, { estado: 'cancelled' })).status).toBe(422);
    expect((await bandeja(admin, { desde: '03/12/2026' })).status).toBe(422);
  });
});

describe('CU-33 · editor del presupuesto (pasos 4–5, A2 informativa)', () => {
  it('contexto institucional, paquete de referencia y disponibilidad de flota por juego', async () => {
    const s = await solicitud(`Escuela Editor ${randomUUID().slice(0, 8)}`);
    const res = await ctx.request.get(`/api/v1/admin/cotizaciones/${s.cotizacionId}`).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      numero: s.numero,
      estado: 'requested',
      ciclo: 'annual',
      jornadas: 2,
      precio: null,
      valida_hasta: null,
      notas: null,
      tiene_pdf: false,
      institucion: {
        tipo_gestion: 'estatal',
        niveles: ['Primaria'],
        domicilio: 'San Martín 450, La Plata, Buenos Aires, CP 1900',
      },
      encargado: { nombre: 'Elena Encargada', email: s.email },
      paquete_base: { id: paquete, precio_mensual_orientativo: 45000, precio_anual_orientativo: 480000, jornadas_incluidas: 2 },
    });
    const porTitulo = Object.fromEntries(res.body.items.map((i: { titulo: string }) => [i.titulo, i]));
    // Fracciones: pide 5, hay 3 en depósito intactas (las dañadas no cuentan) → faltan 2 (A2).
    expect(porTitulo['Fracciones en juego']).toMatchObject({ cantidad: 5, disponibles_deposito: 3, stock_minorista: 12, activo: true });
    expect(porTitulo['Geometría viva']).toMatchObject({ cantidad: 1, disponibles_deposito: 4, stock_minorista: 0 });
  });

  it('RN-33.3: consultar el editor no reserva ni mueve flota', async () => {
    const s = await solicitud(`Escuela Flota ${randomUUID().slice(0, 8)}`);
    await ctx.request.get(`/api/v1/admin/cotizaciones/${s.cotizacionId}`).set(bearer(admin));
    const r = await ctx.pg.query(`SELECT 1 FROM physical_copies WHERE product_id = $1 AND location_status <> 'warehouse'`, [juegoA]);
    expect(r.rows).toHaveLength(0);
  });

  it('inexistente o id mal formado → 404; un no admin → 403', async () => {
    expect((await ctx.request.get(`/api/v1/admin/cotizaciones/${randomUUID()}`).set(bearer(admin))).status).toBe(404);
    expect((await ctx.request.get('/api/v1/admin/cotizaciones/no-es-uuid').set(bearer(admin))).status).toBe(404);
    const s = await solicitud(`Escuela Ajena ${randomUUID().slice(0, 8)}`);
    expect((await ctx.request.get(`/api/v1/admin/cotizaciones/${s.cotizacionId}`).set(bearer((await cuenta()).token))).status).toBe(403);
  });
});
