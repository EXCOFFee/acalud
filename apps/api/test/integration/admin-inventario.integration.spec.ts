import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-31 (v2) · Compras mayoristas e inventario segregado — Backoffice, app real + PostgreSQL real.
const PW = 'correcta-bateria-caballo-grapa';

let ctx: CtxApp;
let admin: { token: string; id: string };
let editorial: string;
let propia: string;
let juegoA: string;
let juegoB: string;
let skuA: string;

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function cuenta(rol: 'docente' | 'admin' = 'docente'): Promise<{ token: string; id: string }> {
  const email = `${randomUUID()}@acalud.test`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, nombre: 'Ana', apellido: 'Admin' });
  await ctx.pg.query(`UPDATE users SET email_verified = true, role = $2 WHERE email = $1`, [email, rol]);
  const token = (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
  const id = (await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email])).rows[0]!.id;
  return { token, id };
}

async function nuevaEditorial(nombre: string, marcaPropia = false): Promise<string> {
  return (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO editorial_partners (name, slug, is_own_brand) VALUES ($1, $2, $3) RETURNING id`,
      [nombre, `ed-${randomUUID().slice(0, 8)}`, marcaPropia],
    )
  ).rows[0]!.id;
}

async function nuevoJuego(nombre: string, editorialId: string, sku: string | null = `SKU${randomUUID().slice(0, 6).toUpperCase()}`): Promise<string> {
  return (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, sku, price, weight_grams, stock, is_active, editorial_partner_id) VALUES ($1, $2, 9999, 500, 10, true, $3) RETURNING id`,
      [nombre, sku, editorialId],
    )
  ).rows[0]!.id;
}

beforeAll(async () => {
  ctx = await levantarApp();
  admin = await cuenta('admin');
  editorial = await nuevaEditorial(`Editorial Lúdica ${randomUUID().slice(0, 6)}`);
  propia = await nuevaEditorial(`Acalud Ediciones ${randomUUID().slice(0, 6)}`, true);
  skuA = `FRA${randomUUID().slice(0, 4).toUpperCase()}`;
  juegoA = await nuevoJuego('Fracciones en juego', editorial, skuA);
  juegoB = await nuevoJuego('Geometría viva', editorial);
});

afterAll(async () => {
  await ctx?.detener();
});

const get = (ruta: string, query: Record<string, string | number> = {}, token = admin.token) =>
  ctx.request.get(`/api/v1/admin/inventario/${ruta}`).query(query).set(bearer(token));

describe('CU-31 · tablero de inventario segregado (pasos 1–3)', () => {
  it('resumen por juego: stock B2C y flota por ubicación (las bajas no cuentan)', async () => {
    const copia = (ubicacion: string, condicion = 'intact', sub: string | null = null) =>
      ctx.pg.query(
        `INSERT INTO physical_copies (product_id, asset_code, location_status, condition_status, current_subscription_id) VALUES ($1, $2, $3, $4, $5)`,
        [juegoB, `T-${randomUUID()}`, ubicacion, condicion, sub],
      );
    await copia('warehouse');
    await copia('warehouse');
    await copia('warehouse', 'retired');
    await copia('in_maintenance', 'damaged');
    const res = await get('stock', { q: 'Geometría viva' });
    expect(res.status).toBe(200);
    expect(res.body.productos).toEqual([
      expect.objectContaining({ producto_id: juegoB, stock_b2c: 10, en_deposito: 2, en_escuelas: 0, en_mantenimiento: 1, retiro_pendiente: 0 }),
    ]);
  });

  it('flota: búsqueda por código o título, con filtros de condición y ubicación', async () => {
    const codigo = `BUSCAR-${randomUUID().slice(0, 6)}`;
    await ctx.pg.query(`INSERT INTO physical_copies (product_id, asset_code) VALUES ($1, $2)`, [juegoA, codigo]);
    const res = await get('flota', { q: codigo });
    expect(res.status).toBe(200);
    expect(res.body.datos).toEqual([
      expect.objectContaining({ codigo, producto_id: juegoA, titulo: 'Fracciones en juego', condicion: 'intact', ubicacion: 'warehouse', escuela: null, sin_prestamos: true }),
    ]);
    expect((await get('flota', { q: codigo, condicion: 'damaged' })).body.datos).toEqual([]);
    expect((await get('flota', { ubicacion: 'cualquiera' })).status).toBe(422);
  });

  it('compras: filtro por editorial y estado; detalle con ítems; inexistente → 404', async () => {
    const compra = (
      await ctx.pg.query<{ id: string; purchase_number: string }>(
        `INSERT INTO supplier_purchases (editorial_partner_id, recorded_by_user_id, invoice_number, total_cost, status)
         VALUES ($1, $2, 'FC-0001', 50000, 'ordered') RETURNING id, purchase_number`,
        [editorial, admin.id],
      )
    ).rows[0]!;
    await ctx.pg.query(
      `INSERT INTO supplier_purchase_items (supplier_purchase_id, product_id, qty_total, qty_allocated_retail, qty_allocated_comodato, unit_cost)
       VALUES ($1, $2, 10, 6, 4, 5000)`,
      [compra.id, juegoA],
    );
    const lista = await get('compras', { editorial_id: editorial, estado: 'ordered' });
    expect(lista.status).toBe(200);
    expect(lista.body.datos).toEqual([
      expect.objectContaining({ id: compra.id, numero: Number(compra.purchase_number), estado: 'ordered', total: 50000, unidades: 10, factura: 'FC-0001' }),
    ]);
    const det = await get(`compras/${compra.id}`);
    expect(det.body).toMatchObject({
      editorial_id: editorial,
      marca_propia: false,
      registrada_por: 'Ana Admin',
      items: [{ producto_id: juegoA, cantidad: 10, retail: 6, comodato: 4, costo_unitario: 5000, subtotal: 50000 }],
      codigos: [],
    });
    expect((await get(`compras/${randomUUID()}`)).status).toBe(404);
  });

  it('A1: sin rol admin → 403; sin sesión → 401', async () => {
    expect((await get('stock', {}, (await cuenta()).token)).status).toBe(403);
    expect((await ctx.request.get('/api/v1/admin/inventario/compras')).status).toBe(401);
  });
});
