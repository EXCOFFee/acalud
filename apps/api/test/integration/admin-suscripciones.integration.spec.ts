import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, escenariosB2B } from './helpers/b2b';

// CU-34 (v2) · Administrar Suscripciones, Tickets y Acta de Recupero — Backoffice, app real + PostgreSQL real.
let ctx: CtxApp;
let b2b: ReturnType<typeof escenariosB2B>;
let admin: string;

beforeAll(async () => {
  ctx = await levantarApp();
  b2b = escenariosB2B(ctx);
  admin = (await b2b.cuenta('admin')).token;
});

afterAll(async () => {
  await ctx?.detener();
});

const get = (ruta: string, query: Record<string, string | number> = {}, token = admin) =>
  ctx.request.get(`/api/v1/admin/suscripciones${ruta}`).query(query).set(bearer(token));

describe('CU-34 · bandeja y ficha de activación (pasos 1–5)', () => {
  it('bandeja con filtros: las altas pendientes de activación primero, con su alerta', async () => {
    const j = await b2b.juego('Fracciones', 2);
    const sufijo = randomUUID().slice(0, 6);
    const a = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }], { nombre: `Escuela Bandeja ${sufijo} A` });
    const b = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }], { nombre: `Escuela Bandeja ${sufijo} B` });
    // B ya activa, con vencimiento lejano: va después y sin alerta.
    await ctx.pg.query(`UPDATE subscription_payments SET status = 'approved', paid_at = now() WHERE subscription_id = $1`, [b.suscripcionId]);
    await ctx.pg.query(
      `UPDATE subscriptions SET status = 'active', start_date = current_date, next_billing_date = current_date + 30 WHERE id = $1`,
      [b.suscripcionId],
    );
    const res = await get('', { institucion: `Bandeja ${sufijo}` });
    expect(res.status).toBe(200);
    expect(res.body.datos.map((f: { id: string }) => f.id)).toEqual([a.suscripcionId, b.suscripcionId]);
    expect(res.body.datos[0]).toMatchObject({ estado: 'pending_payment', alerta: 'activar', pagos_por_revisar: 1, numero_presupuesto: a.numero, precio: 30000 });
    expect(res.body.datos[1]).toMatchObject({ estado: 'active', alerta: null, pagos_por_revisar: 0 });
    expect((await get('', { institucion: `Bandeja ${sufijo}`, estado: 'active' })).body.datos).toHaveLength(1);
    expect((await get('', { estado: 'inexistente' })).status).toBe(422);
  });

  it('ficha: institución, contrato, pago inicial y checklist con ejemplares disponibles en orden FIFO', async () => {
    const j = await b2b.juego('Geometría viva', 3);
    const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 2 }]);
    // Uno dañado y uno ya asignado a otra suscripción no se ofrecen.
    await ctx.pg.query(`INSERT INTO physical_copies (product_id, asset_code, condition_status) VALUES ($1, $2, 'damaged')`, [j, `X-${randomUUID()}`]);
    const res = await get(`/${s.suscripcionId}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      numero_presupuesto: s.numero,
      estado: 'pending_payment',
      ciclo: 'monthly',
      precio: 30000,
      jornadas_incluidas: 2,
      institucion: { entidad_facturacion: 'Cooperadora Escolar' },
      pagos: [{ metodo: 'transfer', estado: 'pending_review', tiene_comprobante: true }],
      asignados: [],
    });
    const item = res.body.items[0] as { cantidad: number; disponibles: { codigo: string }[] };
    expect(item.cantidad).toBe(2);
    expect(item.disponibles.map((d) => d.codigo)).toHaveLength(3);
    expect(item.disponibles[0]!.codigo).toMatch(/-0001$/); // el más antiguo primero
  });

  it('visor del comprobante: enlace firmado; un pago de otra suscripción → 404', async () => {
    const j = await b2b.juego('Ajedrez', 1);
    const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }]);
    const pago = (await get(`/${s.suscripcionId}`)).body.pagos[0] as { id: string };
    const res = await get(`/${s.suscripcionId}/pagos/${pago.id}/comprobante`);
    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/^https:\/\/mock-storage\.com\/comprobantes\/suscripciones\//);
    const otra = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }]);
    expect((await get(`/${otra.suscripcionId}/pagos/${pago.id}/comprobante`)).status).toBe(404);
  });

  it('A1: sin rol admin → 403; inexistente → 404', async () => {
    expect((await get('', {}, (await b2b.cuenta()).token)).status).toBe(403);
    expect((await get(`/${randomUUID()}`)).status).toBe(404);
  });
});
