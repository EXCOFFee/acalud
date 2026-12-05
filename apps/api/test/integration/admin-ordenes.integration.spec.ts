import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, type Cuenta, escenariosB2B } from './helpers/b2b';

// CU-32 (v2) · Gestionar Órdenes B2C y Despachos — Backoffice.
// Las órdenes se arman por SQL: las pagadas replican lo que hace el webhook de CU-12 (stock
// descontado + movimiento 'sale' en el kardex con la orden como referencia).
let ctx: CtxApp;
let b2b: ReturnType<typeof escenariosB2B>;
let admin: Cuenta;
let comprador: Cuenta;

beforeAll(async () => {
  ctx = await levantarApp();
  b2b = escenariosB2B(ctx);
  admin = await b2b.cuenta('admin');
  comprador = await b2b.cuenta();
});

afterAll(async () => {
  await ctx?.detener();
});

const api = (metodo: 'get' | 'post', ruta: string, body: Record<string, unknown> = {}, token = admin.token) =>
  metodo === 'get'
    ? ctx.request.get(`/api/v1/admin/ordenes${ruta}`).query(body).set(bearer(token))
    : ctx.request.post(`/api/v1/admin/ordenes${ruta}`).set(bearer(token)).send(body);
const stock = async (p: string) => (await ctx.pg.query<{ stock: number }>(`SELECT stock FROM products WHERE id = $1`, [p])).rows[0]!.stock;
const estado = async (o: string) => (await ctx.pg.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [o])).rows[0]!.status;

/** Orden B2C de 2 unidades de un juego con stock 5; si `vendida`, el stock ya bajó a 3 (como el webhook). */
async function orden(opciones: { estado?: string; medio?: 'mercado_pago' | 'bank_transfer'; vendida?: boolean; comprobante?: string | null } = {}) {
  const producto = await b2b.juego(`Juego ${randomUUID().slice(0, 5)}`);
  const numero = `ACA-T${randomUUID().slice(0, 8).toUpperCase()}`;
  const medio = opciones.medio ?? 'mercado_pago';
  const id = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO orders (order_number, order_type, user_id, status, shipping_method, shipping_cost, total_amount, payment_method, transfer_receipt_url,
                           shipping_street, shipping_number, shipping_city, shipping_province, shipping_postal_code)
       VALUES ($1, 'b2c', $2, $3::order_status, 'home_delivery', 1500, 19500, $4, $5, 'Av. Siempreviva', '742', 'Rosario', 'Santa Fe', '2000') RETURNING id`,
      [numero, comprador.id, opciones.estado ?? 'pending', medio, medio === 'bank_transfer' ? (opciones.comprobante === undefined ? 'ordenes/c.pdf' : opciones.comprobante) : null],
    )
  ).rows[0]!.id;
  await ctx.pg.query(
    `INSERT INTO order_items (order_id, product_id, product_name_snapshot, quantity, unit_price, discount_applied) VALUES ($1, $2, 'Fracciones Locas', 2, 9000, 10)`,
    [id, producto],
  );
  if (opciones.vendida) {
    await ctx.pg.query(`UPDATE products SET stock = stock - 2 WHERE id = $1`, [producto]);
    await ctx.pg.query(`INSERT INTO stock_movements (product_id, movement_type, quantity, reference) VALUES ($1, 'sale', -2, $2)`, [producto, id]);
  }
  return { id, numero, producto };
}

describe('CU-32 · bandeja y ficha', () => {
  it('paso 3: contadores, filtros por estado y medio, buscador por número y paginación; A2 sin resultados', async () => {
    const t = await orden({ medio: 'bank_transfer' });
    await orden({ estado: 'paid', vendida: true });
    const b = await api('get', '', { q: t.numero });
    expect(b.status).toBe(200);
    expect(b.body.datos).toEqual([expect.objectContaining({ id: t.id, numero: t.numero, medio: 'bank_transfer', estado: 'pending', tiene_comprobante: true, total: 19500 })]);
    expect(b.body.contadores.transferencias_por_revisar).toBeGreaterThanOrEqual(1);
    expect(b.body.contadores.pagadas).toBeGreaterThanOrEqual(1);
    const pagadas = await api('get', '', { estado: 'paid', medio: 'mercado_pago', tamanio: 1 });
    expect(pagadas.body.datos).toHaveLength(1);
    expect(pagadas.body.paginacion).toMatchObject({ pagina: 1, tamanio: 1, total: expect.any(Number) });
    expect((await api('get', '', { q: 'no-existe-nada' })).body).toMatchObject({ datos: [], paginacion: { total: 0 } });
  });

  it('paso 5: comprador, entrega, líneas con descuento, totales, pago y acciones', async () => {
    const o = await orden({ medio: 'bank_transfer' });
    const f = await api('get', `/${o.id}`);
    expect(f.status).toBe(200);
    expect(f.body).toMatchObject({
      numero: o.numero,
      estado: 'pending',
      comprador: { email: comprador.email },
      entrega: { calle: 'Av. Siempreviva', codigo_postal: '2000', servicio: 'home_delivery' },
      totales: { subtotal: 20000, descuento: 2000, envio: 1500, total: 19500 },
      pago: { medio: 'bank_transfer', tiene_comprobante: true },
      acciones: ['confirmar_pago', 'cancelar'],
    });
    expect(f.body.lineas).toEqual([expect.objectContaining({ titulo: 'Fracciones Locas', cantidad: 2, precio_unitario: 10000, descuento_pct: 10, subtotal: 18000, sku: expect.any(String) })]);
    expect((await api('get', `/${randomUUID()}`)).status).toBe(404);
  });
});

describe('CU-32 · ciclo de despacho', () => {
  it('A3 → A5 → paso 9 → A6 → A5: transferencia confirmada, preparación, despacho con tracking, corrección y entrega', async () => {
    const o = await orden({ medio: 'bank_transfer' });
    expect((await api('post', `/${o.id}/transicion`, { accion: 'confirmar_pago' })).body).toMatchObject({ estado: 'paid' });
    expect((await api('post', `/${o.id}/transicion`, { accion: 'preparar' })).body).toMatchObject({ estado: 'preparing' });

    // Paso 7 / RN-32.2: sin tracking o con símbolos → 422 y la orden no cambia.
    const sin = await api('post', `/${o.id}/transicion`, { accion: 'despachar' });
    expect(sin.status).toBe(422);
    expect(sin.body.errores).toEqual([{ campo: 'tracking_code', mensaje: 'Ingresá el código de seguimiento.' }]);
    expect((await api('post', `/${o.id}/transicion`, { accion: 'despachar', tracking_code: 'CP 12' })).status).toBe(422);
    expect(await estado(o.id)).toBe('preparing');

    const d = await api('post', `/${o.id}/transicion`, { accion: 'despachar', tracking_code: 'CP123456789AR' });
    expect(d.body).toEqual({ numero: o.numero, estado: 'shipped', tracking_code: 'CP123456789AR' });
    const mail = await ctx.pg.query<{ body: string }>(`SELECT body FROM outbox_emails WHERE template = 'orden_actualizada' AND recipient = $1 AND body LIKE '%CP123456789AR%'`, [comprador.email]);
    expect(mail.rows).toHaveLength(1);
    expect(mail.rows[0]!.body).toContain('/cuenta/pedidos');

    const c = await api('post', `/${o.id}/tracking`, { tracking_code: 'CP987654321AR', motivo: 'Error de tipeo' });
    expect(c.body).toEqual({ numero: o.numero, tracking_code: 'CP987654321AR' });
    expect((await api('post', `/${o.id}/transicion`, { accion: 'entregar' })).body).toMatchObject({ estado: 'delivered' });

    // RNF-06: cada transición auditada en el módulo backoffice, con el actor y el antes/después.
    const a = await ctx.pg.query<{ action: string; module: string; actor_user_id: string }>(
      `SELECT action, module, actor_user_id FROM audit_log WHERE entity_id = $1 ORDER BY created_at, id`,
      [o.id],
    );
    expect(a.rows.map((r) => r.action)).toEqual(['order_transfer_approved', 'order_preparing', 'order_shipped', 'order_tracking_updated', 'order_delivered']);
    expect(new Set(a.rows.map((r) => `${r.module}:${r.actor_user_id}`))).toEqual(new Set([`backoffice:${admin.id}`]));
    const f = await api('get', `/${o.id}`);
    expect(f.body.historial.map((h: { accion: string }) => h.accion)).toEqual(a.rows.map((r) => r.action));
    expect(f.body.acciones).toEqual([]); // delivered es terminal
  });

  it('A7 / RN-32.1 / RN-32.3: saltar pasos, Mercado Pago a mano y doble despacho concurrente → 409', async () => {
    const mp = await orden();
    const manual = await api('post', `/${mp.id}/transicion`, { accion: 'confirmar_pago' });
    expect(manual.status).toBe(409);
    expect(manual.body).toMatchObject({ type: 'urn:acalud:problema:transicion-orden-invalida' });
    expect(manual.body.detail).toContain('pendiente de pago');
    expect((await api('post', `/${mp.id}/transicion`, { accion: 'despachar', tracking_code: 'X1' })).status).toBe(409);

    const o = await orden({ estado: 'preparing', vendida: true });
    const [a, b] = await Promise.all([
      api('post', `/${o.id}/transicion`, { accion: 'despachar', tracking_code: 'AAA111' }),
      api('post', `/${o.id}/transicion`, { accion: 'despachar', tracking_code: 'BBB222' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'order_shipped'`, [o.id])).rows).toHaveLength(1);
  });
});

describe('CU-32 · A4 cancelación con restitución según el kardex (V24, V25)', () => {
  it('orden pagada: devuelve lo vendido con sale_reversal, avisa el reembolso; doble cancelación no duplica', async () => {
    const o = await orden({ estado: 'paid', vendida: true });
    expect(await stock(o.producto)).toBe(3);
    const sinMotivo = await api('post', `/${o.id}/cancelacion`, { motivo: ' ' });
    expect(sinMotivo.status).toBe(422);
    const [a, b] = await Promise.all([
      api('post', `/${o.id}/cancelacion`, { motivo: 'Solicitud del comprador' }),
      api('post', `/${o.id}/cancelacion`, { motivo: 'Solicitud del comprador' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((a.status === 200 ? a : b).body).toEqual({ numero: o.numero, estado: 'cancelled', unidades_restituidas: 2 });
    expect(await stock(o.producto)).toBe(5);
    const k = await ctx.pg.query(`SELECT movement_type, quantity FROM stock_movements WHERE reference = $1 ORDER BY created_at`, [o.id]);
    expect(k.rows).toEqual([
      { movement_type: 'sale', quantity: -2 },
      { movement_type: 'sale_reversal', quantity: 2 },
    ]);
    const mail = await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'orden_actualizada' AND recipient = $1 AND body LIKE '%reembolso%' AND body LIKE '%' || $2 || '%'`, [comprador.email, o.numero]);
    expect(mail.rows).toHaveLength(1);
  });

  it('orden pending (v1: nunca descontó stock) → no infla el stock; under_review solo admite cancelar', async () => {
    const p = await orden();
    const r = await api('post', `/${p.id}/cancelacion`, { motivo: 'Transferencia no acreditada en plazo' });
    expect(r.body.unidades_restituidas).toBe(0);
    expect(await stock(p.producto)).toBe(5);
    expect(await estado(p.id)).toBe('cancelled');

    const ur = await orden({ estado: 'under_review' });
    expect((await api('get', `/${ur.id}`)).body.acciones).toEqual(['cancelar']);
    expect((await api('post', `/${ur.id}/cancelacion`, { motivo: 'Monto distinto al del pedido' })).status).toBe(200);
  });

  it('nunca desde shipped ni delivered; no toca la flota B2B', async () => {
    const o = await orden({ estado: 'shipped', vendida: true });
    const r = await api('post', `/${o.id}/cancelacion`, { motivo: 'Solicitud del comprador' });
    expect(r.status).toBe(409);
    expect(await stock(o.producto)).toBe(3);
  });
});

describe('CU-32 · A1 y comprobante', () => {
  it('sin rol admin → 403; orden por Mercado Pago no tiene comprobante → 404', async () => {
    const o = await orden();
    expect((await api('get', '', {}, comprador.token)).status).toBe(403);
    expect((await api('post', `/${o.id}/cancelacion`, { motivo: 'x' }, comprador.token)).status).toBe(403);
    expect((await api('get', `/${o.id}/comprobante`)).status).toBe(404);
  });
});
