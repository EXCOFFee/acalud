import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { VencerOrdenes } from '../../src/modules/compras/application/vencer-ordenes';
import { VencerPresupuestos } from '../../src/modules/institucional/application/vencer-presupuestos';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, type Cuenta, escenariosB2B } from './helpers/b2b';
import { cuerpoInstitucion } from './helpers/institucion';

// V1 · Vencimiento automático de órdenes B2C y de cotizaciones B2B, contra la app REAL + PostgreSQL real.
let ctx: CtxApp;
let b2b: ReturnType<typeof escenariosB2B>;
let comprador: Cuenta;
let vencerOrdenes: VencerOrdenes;
let vencerPresupuestos: VencerPresupuestos;

beforeAll(async () => {
  ctx = await levantarApp();
  b2b = escenariosB2B(ctx);
  comprador = await b2b.cuenta();
  vencerOrdenes = ctx.app.get(VencerOrdenes);
  vencerPresupuestos = ctx.app.get(VencerPresupuestos);
});

afterAll(async () => {
  await ctx?.detener();
});

const stock = async (p: string) => (await ctx.pg.query<{ stock: number }>(`SELECT stock FROM products WHERE id = $1`, [p])).rows[0]!.stock;
const estado = async (o: string) => (await ctx.pg.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [o])).rows[0]!.status;

/** Orden B2C de 2 unidades de un juego con stock 5, creada hace `horas`; si `vendida`, el stock bajó a 3 como al crear la orden. */
async function orden(o: { horas: number; estado?: string; medio?: 'mercado_pago' | 'bank_transfer'; comprobante?: boolean; vendida?: boolean }) {
  const producto = await b2b.juego(`Juego ${randomUUID().slice(0, 5)}`);
  const medio = o.medio ?? 'mercado_pago';
  const id = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO orders (order_number, order_type, user_id, status, shipping_method, shipping_cost, total_amount, payment_method, transfer_receipt_url, created_at)
       VALUES ($1, 'b2c', $2, $3::order_status, 'acalud_pickup', 0, 18000, $4, $5, now() - ($6 || ' hours')::interval) RETURNING id`,
      [`ACA-V${randomUUID().slice(0, 8).toUpperCase()}`, comprador.id, o.estado ?? 'pending', medio, medio === 'bank_transfer' && o.comprobante ? 'ordenes/c.pdf' : null, String(o.horas)],
    )
  ).rows[0]!.id;
  await ctx.pg.query(
    `INSERT INTO order_items (order_id, product_id, product_name_snapshot, quantity, unit_price, discount_applied) VALUES ($1, $2, 'Fracciones Locas', 2, 9000, 0)`,
    [id, producto],
  );
  if (o.vendida !== false) {
    await ctx.pg.query(`UPDATE products SET stock = stock - 2 WHERE id = $1`, [producto]);
    await ctx.pg.query(`INSERT INTO stock_movements (product_id, movement_type, quantity, reference) VALUES ($1, 'sale', -2, $2)`, [producto, id]);
  }
  return { id, producto };
}

describe('V1 · vencimiento de órdenes B2C', () => {
  it('Mercado Pago a las 24 h: se cancela, el stock vuelve, queda auditado y se avisa al comprador', async () => {
    const o = await orden({ horas: 25 });
    expect(await stock(o.producto)).toBe(3);

    const r = await vencerOrdenes.ejecutar();
    expect(r.vencidas).toBeGreaterThanOrEqual(1);

    expect(await estado(o.id)).toBe('cancelled');
    expect(await stock(o.producto)).toBe(5);
    const mov = await ctx.pg.query(`SELECT quantity FROM stock_movements WHERE reference = $1 AND movement_type = 'sale_reversal'`, [o.id]);
    expect(mov.rows).toEqual([{ quantity: 2 }]);

    const aud = await ctx.pg.query<{ actor_user_id: string | null; module: string; new_values: { unidades_restituidas: number; medio: string } }>(
      `SELECT actor_user_id, module, new_values FROM audit_log WHERE action = 'order_expired_cancelled' AND entity_id = $1`,
      [o.id],
    );
    expect(aud.rows).toHaveLength(1);
    expect(aud.rows[0]).toMatchObject({ actor_user_id: null, module: 'b2c', new_values: { unidades_restituidas: 2, medio: 'mercado_pago' } });

    const mail = await ctx.pg.query<{ body: string }>(`SELECT body FROM outbox_emails WHERE recipient = $1 AND template = 'orden_actualizada' ORDER BY created_at DESC LIMIT 1`, [comprador.email]);
    expect(mail.rows[0]?.body).toContain('24 horas');
  });

  it('Mercado Pago antes de las 24 h no se toca', async () => {
    const o = await orden({ horas: 23 });
    await vencerOrdenes.ejecutar();
    expect(await estado(o.id)).toBe('pending');
    expect(await stock(o.producto)).toBe(3);
  });

  it('transferencia sin comprobante, vencida por mucho: se cancela y devuelve el stock', async () => {
    // 200 h corridas incluyen como máximo dos fines de semana (96 h): sobran más de 48 h hábiles, cualquiera sea el día.
    const o = await orden({ horas: 200, medio: 'bank_transfer', comprobante: false });
    await vencerOrdenes.ejecutar();
    expect(await estado(o.id)).toBe('cancelled');
    expect(await stock(o.producto)).toBe(5);
  });

  it('transferencia sin comprobante dentro del plazo (10 h) no se toca', async () => {
    const o = await orden({ horas: 10, medio: 'bank_transfer', comprobante: false });
    await vencerOrdenes.ejecutar();
    expect(await estado(o.id)).toBe('pending');
  });

  it('transferencia CON comprobante no vence nunca: espera al Backoffice', async () => {
    const o = await orden({ horas: 400, medio: 'bank_transfer', comprobante: true });
    await vencerOrdenes.ejecutar();
    expect(await estado(o.id)).toBe('pending');
    expect(await stock(o.producto)).toBe(3);
  });

  it('solo vencen las `pending`: una orden pagada vieja queda igual', async () => {
    const o = await orden({ horas: 100, estado: 'paid' });
    await vencerOrdenes.ejecutar();
    expect(await estado(o.id)).toBe('paid');
    expect(await stock(o.producto)).toBe(3);
  });

  it('una orden de v1 sin venta en el kardex se cancela sin tocar el stock', async () => {
    const o = await orden({ horas: 30, vendida: false });
    await vencerOrdenes.ejecutar();
    expect(await estado(o.id)).toBe('cancelled');
    expect(await stock(o.producto)).toBe(5);
  });

  it('es idempotente: una segunda pasada no devuelve el stock dos veces', async () => {
    const o = await orden({ horas: 26 });
    await vencerOrdenes.ejecutar();
    const segunda = await vencerOrdenes.ejecutar();
    expect(await stock(o.producto)).toBe(5);
    expect(segunda.vencidas).toBe(0);
  });
});

describe('V1 · vencimiento de cotizaciones B2B', () => {
  async function cotizacionEnviada(validaHasta: number): Promise<string> {
    const encargado = await b2b.cuenta();
    const inst = await ctx.request.post('/api/v1/instituciones').set(bearer(encargado.token)).send(cuerpoInstitucion({ entidad_facturacion: 'Cooperadora Escolar N°1' }));
    const institucionId = inst.body.institucion_id as string;
    const juego = await b2b.juego(`Juego ${randomUUID().slice(0, 5)}`);
    const sol = await ctx.request
      .post(`/api/v1/instituciones/${institucionId}/cotizaciones`)
      .set(bearer(encargado.token))
      .send({ paquete_id: null, ciclo: 'annual', jornadas: 1, items: [{ producto_id: juego, cantidad: 2 }] });
    const id = (sol.body.cotizacion_id ?? sol.body.id) as string;
    await ctx.pg.query(`UPDATE b2b_quotes SET status = 'sent', custom_price = 1000, valid_until = $2::date, pdf_url = 'x/y.pdf' WHERE id = $1`, [id, await b2b.dia(validaHasta)]);
    return id;
  }
  const estadoCot = async (id: string) => (await ctx.pg.query<{ status: string }>(`SELECT status FROM b2b_quotes WHERE id = $1`, [id])).rows[0]!.status;

  it('una `sent` con vigencia anterior a hoy pasa a `expired` y queda auditada; la de hoy sigue vigente', async () => {
    const vencida = await cotizacionEnviada(-1);
    const vigente = await cotizacionEnviada(0);

    const r = await vencerPresupuestos.ejecutar();
    expect(r.vencidos).toBeGreaterThanOrEqual(1);
    expect(await estadoCot(vencida)).toBe('expired');
    expect(await estadoCot(vigente)).toBe('sent');

    const aud = await ctx.pg.query<{ module: string; actor_user_id: string | null }>(`SELECT module, actor_user_id FROM audit_log WHERE action = 'quote_expired' AND entity_id = $1`, [vencida]);
    expect(aud.rows).toEqual([{ module: 'b2b', actor_user_id: null }]);
    expect((await vencerPresupuestos.ejecutar()).vencidos).toBe(0); // idempotente
  });
});
