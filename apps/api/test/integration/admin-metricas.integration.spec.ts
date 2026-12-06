import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, type Cuenta, escenariosB2B } from './helpers/b2b';

// CU-36 (v2) · Ver Métricas Comerciales Internas — Backoffice, solo lectura (salvo la auditoría de A4).
let ctx: CtxApp;
let b2b: ReturnType<typeof escenariosB2B>;
let admin: Cuenta;
let comprador: Cuenta;
let aliada: string;
let propia: string;
let juegoA: string;
let juegoB: string;
let juegoC: string;

const get = (query: Record<string, unknown> = {}, token = admin.token) => ctx.request.get('/api/v1/admin/metricas').query(query).set(bearer(token));

async function editorial(nombre: string, propiaMarca: boolean, margen: number | null): Promise<string> {
  return (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO editorial_partners (name, slug, is_own_brand, wholesale_margin_pct, is_active) VALUES ($1, $2, $3, $4, true) RETURNING id`,
      [nombre, `ed-${randomUUID().slice(0, 8)}`, propiaMarca, margen],
    )
  ).rows[0]!.id;
}

async function juego(nombre: string, editorialId: string, stock: number): Promise<string> {
  return (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, sku, price, weight_grams, stock, is_active, editorial_partner_id) VALUES ($1, $2, 10000, 500, $3, true, $4) RETURNING id`,
      [nombre, `M${randomUUID().slice(0, 7).toUpperCase()}`, stock, editorialId],
    )
  ).rows[0]!.id;
}

// `purchase_date` explícita (ayer): el DEFAULT es CURRENT_DATE en UTC y de 21:00 a 24:00 hora argentina
// ya es "mañana" respecto del `hasta` del filtro, con lo que el costo de la compra no se contaba.
async function lote(editorialId: string, productoId: string, cantidad: number, costo: number, estado: 'received' | 'ordered' = 'received'): Promise<string> {
  const compra = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO supplier_purchases (editorial_partner_id, recorded_by_user_id, invoice_number, total_cost, status, purchase_date) VALUES ($1, $2, $3, $4, $5, current_date - 1) RETURNING id`,
      [editorialId, admin.id, `FC-${randomUUID().slice(0, 6)}`, cantidad * costo, estado],
    )
  ).rows[0]!.id;
  return (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO supplier_purchase_items (supplier_purchase_id, product_id, qty_total, qty_allocated_retail, qty_allocated_comodato, unit_cost) VALUES ($1, $2, $3, $3, 0, $4) RETURNING id`,
      [compra, productoId, cantidad, costo],
    )
  ).rows[0]!.id;
}

/** Orden B2C con envío de $1.500; `unit_price` es lo cobrado (ya descontado), como lo graba el checkout. */
async function orden(estado: string, lineas: { juego: string; cantidad: number; precio: number; descuento?: number }[], diasAtras = 0): Promise<void> {
  const total = lineas.reduce((s, l) => s + l.cantidad * l.precio, 0) + 1500;
  const id = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO orders (order_number, order_type, user_id, status, shipping_method, shipping_cost, total_amount, created_at)
       VALUES ($1, 'b2c', $2, $3::order_status, 'home_delivery', 1500, $4, now() - make_interval(days => $5::int)) RETURNING id`,
      [`ACA-M${randomUUID().slice(0, 8)}`, comprador.id, estado, total, diasAtras],
    )
  ).rows[0]!.id;
  for (const l of lineas) {
    await ctx.pg.query(`INSERT INTO order_items (order_id, product_id, product_name_snapshot, quantity, unit_price, discount_applied) VALUES ($1, $2, 'x', $3, $4, $5)`, [
      id,
      l.juego,
      l.cantidad,
      l.precio,
      l.descuento ?? 0,
    ]);
  }
}

beforeAll(async () => {
  ctx = await levantarApp();
  b2b = escenariosB2B(ctx);
  admin = await b2b.cuenta('admin');
  comprador = await b2b.cuenta();
  aliada = await editorial('Factor Estudios', false, 40);
  propia = await editorial('Acalud Juegos', true, null);
  juegoA = await juego('Fracciones Locas', aliada, 3);
  juegoB = await juego('Mapas Vivos', aliada, 0);
  juegoC = await juego('=SUMA(1;2)', propia, 50); // A4: nombre "peligroso" para la planilla

  // Costo promedio ponderado de A: (10 × 4.000 + 10 × 6.000) / 20 = 5.000. El lote "ordered" no cuenta.
  await lote(aliada, juegoA, 10, 4000);
  await lote(aliada, juegoA, 10, 6000);
  await lote(aliada, juegoA, 10, 1, 'ordered');

  await orden('paid', [{ juego: juegoA, cantidad: 2, precio: 9000, descuento: 10 }]); // lista 10.000 con 10 %
  await orden('delivered', [{ juego: juegoB, cantidad: 1, precio: 10000 }]); // sin lote: margen estimado (40 %)
  await orden('shipped', [{ juego: juegoC, cantidad: 1, precio: 5000 }]); // sin lote ni margen: sin dato
  await orden('pending', [{ juego: juegoA, cantidad: 5, precio: 10000 }]); // RN-36.1: no es ingreso
  await orden('cancelled', [{ juego: juegoA, cantidad: 5, precio: 10000 }]);
  await orden('paid', [{ juego: juegoA, cantidad: 7, precio: 10000 }], 45); // fuera de los últimos 30 días
});

afterAll(async () => {
  await ctx?.detener();
});

describe('CU-36 · ventas, margen y reposición (B2C)', () => {
  it('pasos 3–4 / RN-36.1 / RN-36.2 / A3: ingresos netos, descuentos, margen real y estimado por editorial', async () => {
    const r = await get({ editorial: aliada });
    expect(r.status).toBe(200);
    const k = r.body.kpis;
    expect(k.ingresos_b2c).toEqual({ ordenes: null, total_con_envio: null, envio: null, neto_productos: 28000 }); // con filtro el envío no se imputa
    expect(k.unidades).toBe(3);
    expect(k.descuentos_volumen).toBe(2000);
    // A: 18.000 − 2 × 5.000 = 8.000 (real). B: 10.000 − 10.000 × 0,6 = 4.000 (estimado).
    expect(k.margen).toEqual({ monto: 12000, pct: 42.86, productos_estimados: 1, productos_sin_dato: 0 });
    expect(r.body.editoriales).toEqual([
      expect.objectContaining({ id: aliada, nombre: 'Factor Estudios', propia: false, unidades: 3, ventas: 28000, costo: 16000, margen: 12000, margen_pct: 42.86, margen_referencial_pct: 40, desvio_pp: 2.86, con_estimados: true }),
    ]);
    expect(r.body.productos).toEqual([
      expect.objectContaining({ id: juegoA, ventas: 18000, costo: 10000, margen: 8000, origen_costo: 'real', descuento_volumen: 2000 }),
      expect.objectContaining({ id: juegoB, ventas: 10000, costo: 6000, margen: 4000, origen_costo: 'estimado' }),
    ]);
  });

  it('RN-36.4 / A2: marca propia con la misma fórmula; sin costo ni margen → N/D (null) sin dividir por cero', async () => {
    const r = await get({ editorial: 'propia' });
    expect(r.body.kpis.margen).toEqual({ monto: 0, pct: null, productos_estimados: 0, productos_sin_dato: 1 });
    expect(r.body.editoriales).toEqual([expect.objectContaining({ id: propia, propia: true, margen_pct: null, desvio_pp: null, con_sin_dato: true })]);
  });

  it('sin filtros: total con envío solo de órdenes confirmadas; pendientes y canceladas aparte', async () => {
    const k = (await get()).body.kpis;
    expect(k.ingresos_b2c).toEqual({ ordenes: 3, total_con_envio: 37500, envio: 4500, neto_productos: 33000 });
    expect(k.ordenes_no_confirmadas).toEqual({ pendientes: 1, canceladas: 1 });
  });

  it('alertas de stock: en cero o bajo el umbral, último costo y días de cobertura; el umbral se ajusta', async () => {
    const r = await get({ editorial: aliada });
    expect(r.body.alertas_stock.umbral).toBe(5);
    expect(r.body.alertas_stock.datos).toEqual([
      expect.objectContaining({ id: juegoB, stock: 0, ultimo_costo: null, vendidas_periodo: 1, cobertura_dias: 0 }),
      expect.objectContaining({ id: juegoA, stock: 3, ultimo_costo: 6000, vendidas_periodo: 2, cobertura_dias: 45 }), // 3 ÷ (2 ÷ 30)
    ]);
    const conUmbralCero = await get({ editorial: aliada, umbral: 0 });
    expect(conUmbralCero.body.alertas_stock.datos.map((a: { id: string }) => a.id)).toEqual([juegoB]);
    expect((await get({ producto_id: juegoC, umbral: 60 })).body.alertas_stock.datos[0]).toMatchObject({ id: juegoC, cobertura_dias: 1500 });
  });

  it('A2 / A5: período sin movimientos en $0 y N/D con las alertas visibles; desde > hasta → 422 con el texto del CU', async () => {
    const vacio = await get({ desde: '2001-01-01', hasta: '2001-01-31', editorial: aliada });
    expect(vacio.status).toBe(200);
    expect(vacio.body.kpis).toMatchObject({ unidades: 0, margen: { monto: 0, pct: null }, conversion_b2b: { pct: null }, ingresos_b2c: { neto_productos: 0 } });
    expect(vacio.body.alertas_stock.datos).toHaveLength(2);
    const mal = await get({ desde: '2026-03-10', hasta: '2026-03-01' });
    expect(mal.status).toBe(422);
    expect(mal.body.detail).toBe('La fecha inicial no puede ser posterior a la fecha final.');
    expect(mal.body.errores).toEqual([{ campo: 'desde', mensaje: 'La fecha inicial no puede ser posterior a la fecha final.' }]);
    expect((await get({ desde: '2026-02-30' })).status).toBe(422);
  });
});

describe('CU-36 · cartera B2B y flota', () => {
  it('secciones 2, 4 y 5: cobros, recurrente mensual, conversión, alertas de vencimiento y mora; filtros B2B', async () => {
    const antes = (await get()).body;
    const s1 = await b2b.suscripcion(admin.token, [{ juego: juegoA, cantidad: 1 }], { ciclo: 'annual' });
    const s2 = await b2b.suscripcion(admin.token, [{ juego: juegoA, cantidad: 1 }]);
    await ctx.pg.query(`UPDATE subscription_payments SET status = 'approved', paid_at = now(), amount = 36000 WHERE subscription_id = $1`, [s1.suscripcionId]);
    await ctx.pg.query(`UPDATE subscriptions SET status = 'active', agreed_price = 36000, next_billing_date = current_date + 5 WHERE id = $1`, [s1.suscripcionId]);
    await ctx.pg.query(`UPDATE subscriptions SET status = 'past_due', next_billing_date = current_date - 3 WHERE id = $1`, [s2.suscripcionId]);

    const r = (await get()).body;
    expect(r.kpis.ingresos_b2b.cobrado - antes.kpis.ingresos_b2b.cobrado).toBe(36000);
    expect(r.kpis.ingresos_b2b.recurrente_mensual - antes.kpis.ingresos_b2b.recurrente_mensual).toBe(3000); // anual ÷ 12
    expect(r.kpis.conversion_b2b).toMatchObject({ emitidas: antes.kpis.conversion_b2b.emitidas + 2, aprobadas: antes.kpis.conversion_b2b.aprobadas + 2, pct: 100 });
    expect(r.cartera.por_estado).toMatchObject({ active: 1, past_due: 1 });
    expect(r.cartera.alertas.map((a: { id: string }) => a.id)).toEqual([s2.suscripcionId, s1.suscripcionId]); // mora primero
    expect(r.cartera.alertas[1]).toMatchObject({ estado: 'active', precio: 36000, ciclo: 'annual', numero_presupuesto: expect.any(Number) });

    const privadas = (await get({ gestion: 'privada' })).body;
    expect(privadas.cartera.alertas).toEqual([]);
    expect(privadas.kpis.ingresos_b2b.cobrado).toBe(0);
    expect((await get({ estado_suscripcion: 'past_due' })).body.cartera.alertas.map((a: { id: string }) => a.id)).toEqual([s2.suscripcionId]);
    // V33: los filtros B2B no tocan las ventas B2C.
    expect(privadas.kpis.ingresos_b2c.neto_productos).toBe(r.kpis.ingresos_b2c.neto_productos);
  });

  it('sección 5: distribución, inversión en copias activas (sin bajas) y tasa de tickets', async () => {
    const antes = (await get()).body.flota;
    const item = await lote(aliada, juegoB, 2, 7000);
    await ctx.pg.query(`INSERT INTO physical_copies (product_id, supplier_purchase_item_id, asset_code) VALUES ($1, $2, $3)`, [juegoB, item, `M-${randomUUID()}`]);
    await ctx.pg.query(`INSERT INTO physical_copies (product_id, supplier_purchase_item_id, asset_code, condition_status) VALUES ($1, $2, $3, 'retired')`, [juegoB, item, `M-${randomUUID()}`]);
    const f = (await get()).body.flota;
    expect(f.por_ubicacion.warehouse - (antes.por_ubicacion.warehouse ?? 0)).toBe(2);
    expect(f.por_condicion.retired - (antes.por_condicion.retired ?? 0)).toBe(1);
    expect(f.copias_activas - antes.copias_activas).toBe(1);
    expect(f.inversion - antes.inversion).toBe(7000);
    expect(f).toMatchObject({ tickets_abiertos: expect.any(Number), cargos_recupero: expect.any(Number) });
    expect(f.ingresos_b2b_acumulados).toBeGreaterThanOrEqual(36000);
  });
});

describe('CU-36 · exportación y permisos', () => {
  it('A4: Excel y CSV con los filtros activos, neutralizando fórmulas, y auditados', async () => {
    const x = await ctx.request.get('/api/v1/admin/metricas/exportar').query({ formato: 'xlsx', editorial: aliada }).set(bearer(admin.token)).buffer(true);
    expect(x.status).toBe(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    expect(x.headers['content-disposition']).toMatch(/Acalud_Metricas_Comerciales_\d{4}-\d{2}-\d{2}_a_\d{4}-\d{2}-\d{2}\.xlsx/);

    const c = await ctx.request
      .get('/api/v1/admin/metricas/exportar')
      .query({ formato: 'csv', producto_id: juegoC })
      .set(bearer(admin.token))
      .buffer(true)
      .parse((res, cb) => {
        let s = '';
        res.setEncoding('utf8');
        res.on('data', (d: string) => (s += d));
        res.on('end', () => cb(null, s));
      });
    expect(c.status).toBe(200);
    const texto = c.body as string;
    expect(texto.charCodeAt(0)).toBe(0xfeff);
    expect(texto).toContain('Por_Editorial');
    expect(texto).toContain(`"'=SUMA(1;2)"`); // nombre neutralizado y entrecomillado por el ";"
    expect(texto).toContain('Margen bruto B2C (%);N/D');

    const a = await ctx.pg.query<{ module: string; actor_user_id: string; new_values: { formato: string; filtros: { producto_id: string } } }>(
      `SELECT module, actor_user_id, new_values FROM audit_log WHERE action = 'commercial_report_exported' AND entity_type = 'commercial_metrics' ORDER BY created_at`,
    );
    expect(a.rows).toHaveLength(2);
    expect(a.rows[1]).toMatchObject({ module: 'backoffice', actor_user_id: admin.id, new_values: { formato: 'csv', filtros: { producto_id: juegoC } } });
    expect((await ctx.request.get('/api/v1/admin/metricas/exportar').query({ formato: 'pdf' }).set(bearer(admin.token))).status).toBe(422);
  });

  it('A1 / RNF-02: sin rol admin → 403, sin auditoría', async () => {
    const antes = (await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'commercial_report_exported'`)).rowCount;
    expect((await get({}, comprador.token)).status).toBe(403);
    expect((await ctx.request.get('/api/v1/admin/metricas/exportar').query({ formato: 'csv' }).set(bearer(comprador.token))).status).toBe(403);
    expect((await ctx.request.get('/api/v1/admin/metricas')).status).toBe(401);
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'commercial_report_exported'`)).rowCount).toBe(antes);
  });
});
