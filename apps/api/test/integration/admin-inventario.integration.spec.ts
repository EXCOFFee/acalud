import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-31 (v2) · Compras mayoristas e inventario segregado — Backoffice, app real + PostgreSQL real.
const PW = 'Correcta-bateria-caballo-grapa9';

let ctx: CtxApp;
let admin: { token: string; id: string };
let editorial: string;
let propia: string;
let juegoA: string;
let juegoB: string;
let juegoPropio: string;
let juegoSinSku: string;
let skuA: string;

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function cuenta(rol: 'buyer' | 'admin' = 'buyer'): Promise<{ token: string; id: string }> {
  const email = `${randomUUID()}@acalud.test`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Ana Admin', acepta_terminos: true });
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
  juegoPropio = await nuevoJuego('Ludo de las provincias', propia);
  juegoSinSku = await nuevoJuego('Juego sin SKU', editorial, null);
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

const post = (ruta: string, body: Record<string, unknown>, token = admin.token) =>
  ctx.request.post(`/api/v1/admin/inventario/${ruta}`).set(bearer(token)).send(body);

const stockDe = async (id: string) => (await ctx.pg.query<{ stock: number }>(`SELECT stock FROM products WHERE id = $1`, [id])).rows[0]!.stock;
const copiasDe = async (id: string) =>
  (await ctx.pg.query<{ asset_code: string }>(`SELECT asset_code FROM physical_copies WHERE product_id = $1 ORDER BY asset_code`, [id])).rows.map((r) => r.asset_code);

describe('CU-31 · registrar y recibir un lote (pasos 4–10)', () => {
  it('recepción inmediata: suma B2C con kardex, serializa el comodato con códigos correlativos y audita', async () => {
    const stockA = await stockDe(juegoA);
    const res = await post('compras', {
      editorial_id: editorial,
      factura: 'FC-A-0001-00001234',
      notas: 'Lote de inicio de ciclo',
      items: [
        { producto_id: juegoA, cantidad: 10, retail: 6, comodato: 4, costo_unitario: 5000 },
        { producto_id: juegoB, cantidad: 3, retail: 3, comodato: 0, costo_unitario: 2000.5 },
      ],
      recibir_ahora: true,
    });
    expect(res.status).toBe(201);
    const codigos = [1, 2, 3, 4].map((n) => `ACA-${skuA}-000${n}`);
    expect(res.body).toEqual({
      compra_id: expect.any(String),
      numero: expect.any(Number),
      recepcion: { numero: res.body.numero, unidades_b2c: 9, ejemplares: 4, codigos },
    });
    expect(await stockDe(juegoA)).toBe(stockA + 6);
    const kardex = await ctx.pg.query<{ movement_type: string; quantity: number }>(
      `SELECT movement_type, quantity FROM stock_movements WHERE product_id = $1 AND reference = $2`,
      [juegoA, `supplier_purchase:${res.body.compra_id}`],
    );
    expect(kardex.rows).toEqual([{ movement_type: 'restock', quantity: 6 }]);

    const copias = await ctx.pg.query<{ condition_status: string; location_status: string; current_subscription_id: string | null; ligado: boolean }>(
      `SELECT pc.condition_status, pc.location_status, pc.current_subscription_id, pc.supplier_purchase_item_id IS NOT NULL AS ligado
         FROM physical_copies pc WHERE pc.asset_code = ANY($1::text[])`,
      [codigos],
    );
    expect(copias.rows).toHaveLength(4);
    expect(new Set(copias.rows.map((c) => JSON.stringify(c)))).toEqual(
      new Set([JSON.stringify({ condition_status: 'intact', location_status: 'warehouse', current_subscription_id: null, ligado: true })]),
    );

    const compra = await ctx.pg.query<{ status: string; total_cost: string; purchase_date: string; recorded_by_user_id: string }>(
      `SELECT status, total_cost, to_char(purchase_date, 'YYYY-MM-DD') AS purchase_date, recorded_by_user_id FROM supplier_purchases WHERE id = $1`,
      [res.body.compra_id],
    );
    expect(compra.rows[0]).toMatchObject({ status: 'received', total_cost: '56001.50', recorded_by_user_id: admin.id });
    const audit = await ctx.pg.query<{ module: string; new_values: Record<string, unknown> }>(
      `SELECT module, new_values FROM audit_log WHERE action = 'supplier_purchase_received' AND entity_id = $1`,
      [res.body.compra_id],
    );
    expect(audit.rows[0]).toMatchObject({ module: 'backoffice', new_values: { ejemplares: 4, codigos_desde: codigos[0], codigos_hasta: codigos[3] } });

    // El detalle muestra los códigos para las etiquetas; un segundo lote sigue la numeración.
    expect((await get(`compras/${res.body.compra_id}`)).body.codigos.map((c: { codigo: string }) => c.codigo)).toEqual(codigos);
    const otro = await post('compras', { editorial_id: editorial, items: [{ producto_id: juegoA, cantidad: 2, retail: 0, comodato: 2, costo_unitario: 5000 }], recibir_ahora: true });
    expect(otro.body.recepcion.codigos).toEqual([`ACA-${skuA}-0005`, `ACA-${skuA}-0006`]);
  });

  it('RN-31.1: la producción propia entra por el mismo circuito', async () => {
    const res = await post('compras', { editorial_id: propia, items: [{ producto_id: juegoPropio, cantidad: 5, retail: 5, comodato: 0, costo_unitario: 1200 }], recibir_ahora: true });
    expect(res.status).toBe(201);
    expect(res.body.recepcion.unidades_b2c).toBe(5);
  });

  it('A2: pendiente sin tocar stock ni flota; al recibir se puede ajustar la distribución; recibida no se recibe dos veces', async () => {
    const antes = await stockDe(juegoB);
    const copiasAntes = (await copiasDe(juegoB)).length;
    const res = await post('compras', { editorial_id: editorial, items: [{ producto_id: juegoB, cantidad: 8, retail: 4, comodato: 4, costo_unitario: 2000 }] });
    expect(res.status).toBe(201);
    expect(res.body.recepcion).toBeNull();
    expect(await stockDe(juegoB)).toBe(antes);
    expect((await copiasDe(juegoB)).length).toBe(copiasAntes);
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'supplier_purchase_ordered' AND entity_id = $1`, [res.body.compra_id])).rows).toHaveLength(1);

    const mal = await post(`compras/${res.body.compra_id}/recepcion`, { distribucion: [{ producto_id: juegoB, retail: 8, comodato: 1 }] });
    expect(mal.status).toBe(422);
    expect(mal.body.detail).toBe('Geometría viva: la asignación suma 9 y la cantidad total es 8 (sobra 1 unidad).');

    const ok = await post(`compras/${res.body.compra_id}/recepcion`, { distribucion: [{ producto_id: juegoB, retail: 8, comodato: 0 }] });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ unidades_b2c: 8, ejemplares: 0, codigos: [] });
    expect(await stockDe(juegoB)).toBe(antes + 8);
    const otra = await post(`compras/${res.body.compra_id}/recepcion`, {});
    expect(otra.status).toBe(409);
    expect(otra.body.detail).toBe('La compra ya fue recibida: sus cantidades y costos no se pueden modificar ni cancelar.');
  });

  it('A3: cancelar una pendiente con motivo; una recibida no se cancela (RN-31.2)', async () => {
    const res = await post('compras', { editorial_id: editorial, items: [{ producto_id: juegoA, cantidad: 1, retail: 1, comodato: 0, costo_unitario: 1 }] });
    expect((await post(`compras/${res.body.compra_id}/cancelacion`, {})).status).toBe(422);
    const ok = await post(`compras/${res.body.compra_id}/cancelacion`, { motivo: 'La editorial no tenía stock' });
    expect(ok.status).toBe(200);
    expect((await get(`compras/${res.body.compra_id}`)).body.estado).toBe('cancelled');
    expect((await post(`compras/${res.body.compra_id}/recepcion`, {})).status).toBe(409);

    const recibida = await post('compras', { editorial_id: editorial, items: [{ producto_id: juegoA, cantidad: 1, retail: 1, comodato: 0, costo_unitario: 1 }], recibir_ahora: true });
    expect((await post(`compras/${recibida.body.compra_id}/cancelacion`, { motivo: 'x' })).status).toBe(409);
  });

  it('A4: RN-10 con la diferencia exacta, juego repetido, de otra editorial, costo negativo, editorial inactiva o juego sin SKU', async () => {
    const linea = (extra: Record<string, unknown>) => ({ producto_id: juegoA, cantidad: 10, retail: 6, comodato: 3, costo_unitario: 100, ...extra });
    const rn10 = await post('compras', { editorial_id: editorial, items: [linea({})] });
    expect(rn10.status).toBe(422);
    expect(rn10.body.detail).toContain('Línea 1: la asignación suma 9 y la cantidad total es 10 (falta 1 unidad).');
    const repetido = await post('compras', { editorial_id: editorial, items: [linea({ comodato: 4 }), linea({ comodato: 4 })] });
    expect(repetido.body.detail).toContain('Línea 2: el juego ya está cargado en este lote.');
    const ajeno = await post('compras', { editorial_id: editorial, items: [linea({ producto_id: juegoPropio, comodato: 4 })] });
    expect(ajeno.status).toBe(422);
    expect(ajeno.body.detail).toBe('Estos juegos no son de la editorial elegida: Ludo de las provincias.');
    expect((await post('compras', { editorial_id: editorial, items: [linea({ comodato: 4, costo_unitario: -1 })] })).status).toBe(422);

    const inactiva = await nuevaEditorial(`Inactiva ${randomUUID().slice(0, 6)}`);
    await ctx.pg.query(`UPDATE editorial_partners SET is_active = false WHERE id = $1`, [inactiva]);
    expect((await post('compras', { editorial_id: inactiva, items: [linea({ comodato: 4 })] })).body.detail).toBe('Elegí una editorial activa.');

    const sinSku = await post('compras', { editorial_id: editorial, items: [{ producto_id: juegoSinSku, cantidad: 2, retail: 0, comodato: 2, costo_unitario: 1 }], recibir_ahora: true });
    expect(sinSku.status).toBe(422);
    expect(sinSku.body.detail).toBe('Para generar los códigos de los ejemplares en comodato, cargá el SKU de: Juego sin SKU.');
    // Sin comodato no hace falta SKU.
    expect((await post('compras', { editorial_id: editorial, items: [{ producto_id: juegoSinSku, cantidad: 2, retail: 2, comodato: 0, costo_unitario: 1 }], recibir_ahora: true })).status).toBe(201);
  });

  it('A6 / RNF-03: dos recepciones simultáneas del mismo juego no repiten códigos', async () => {
    const lote = () => post('compras', { editorial_id: editorial, items: [{ producto_id: juegoA, cantidad: 3, retail: 0, comodato: 3, costo_unitario: 1 }], recibir_ahora: true });
    const [r1, r2] = await Promise.all([lote(), lote()]);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    const todos = [...r1.body.recepcion.codigos, ...r2.body.recepcion.codigos];
    expect(new Set(todos).size).toBe(6);
  });

  it('A1: un no admin no registra compras', async () => {
    expect((await post('compras', { editorial_id: editorial, items: [] }, (await cuenta()).token)).status).toBe(403);
  });
});

describe('CU-31 · A5 movimientos internos en depósito', () => {
  /** Juego propio de cada test (con SKU y stock 10) para no depender de los otros. */
  const juegoFresco = () => nuevoJuego(`Juego ${randomUUID().slice(0, 6)}`, editorial);
  const copia = async (productoId: string, extra: { ubicacion?: string; condicion?: string } = {}) =>
    (
      await ctx.pg.query<{ id: string; asset_code: string }>(
        `INSERT INTO physical_copies (product_id, asset_code, location_status, condition_status) VALUES ($1, $2, $3, $4) RETURNING id, asset_code`,
        [productoId, `T-${randomUUID()}`, extra.ubicacion ?? 'warehouse', extra.condicion ?? 'intact'],
      )
    ).rows[0]!;
  const estadoCopia = async (id: string) =>
    (await ctx.pg.query<{ location_status: string; condition_status: string }>(`SELECT location_status, condition_status FROM physical_copies WHERE id = $1`, [id])).rows[0]!;

  it('stock B2C → comodato: descuenta con kardex, crea los ejemplares y no deja el stock negativo (RN-31.4)', async () => {
    const j = await juegoFresco();
    const res = await post('reasignaciones/a-comodato', { producto_id: j, cantidad: 3 });
    expect(res.status).toBe(201);
    expect(res.body.codigos).toHaveLength(3);
    expect(await stockDe(j)).toBe(7);
    const k = await ctx.pg.query<{ movement_type: string; quantity: number }>(`SELECT movement_type, quantity FROM stock_movements WHERE product_id = $1`, [j]);
    expect(k.rows).toEqual([{ movement_type: 'reallocation', quantity: -3 }]);
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'inventory_reallocated_to_comodato' AND entity_id = $1`, [j])).rows).toHaveLength(1);

    const demasiado = await post('reasignaciones/a-comodato', { producto_id: j, cantidad: 8 });
    expect(demasiado.status).toBe(409);
    expect(demasiado.body.detail).toBe('No alcanza el stock B2C: hay 7 unidades disponibles.');
    expect(await stockDe(j)).toBe(7);
  });

  it('comodato → stock B2C: solo un ejemplar en depósito, intacto y nunca prestado', async () => {
    const j = await juegoFresco();
    const libre = await copia(j);
    const res = await post(`flota/${libre.id}/a-stock`, {});
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ codigo: libre.asset_code });
    expect(await estadoCopia(libre.id)).toEqual({ location_status: 'transferred_to_retail', condition_status: 'retired' });
    expect(await stockDe(j)).toBe(11);
    expect((await post(`flota/${libre.id}/a-stock`, {})).status).toBe(409); // ya salió de la flota

    const danada = await copia(j, { condicion: 'damaged' });
    expect((await post(`flota/${danada.id}/a-stock`, {})).body.detail).toBe('Solo se puede pasar al stock B2C un ejemplar en depósito y en estado intacto.');
  });

  it('RN-31.3: un ejemplar asignado a una escuela no se mueve ni se da de baja', async () => {
    const j = await juegoFresco();
    // Escenario mínimo de suscripción para respetar ck_copy_location_subscription.
    const u = (await ctx.pg.query<{ id: string }>(`SELECT id FROM users LIMIT 1`)).rows[0]!.id;
    const inst = (
      await ctx.pg.query<{ id: string }>(
        `INSERT INTO institutions (legal_name, tax_id, email) VALUES ('Escuela Flota', $1, $2) RETURNING id`,
        [String(Date.now()).slice(-11).padStart(11, '3'), `${randomUUID()}@escuela.edu.ar`],
      )
    ).rows[0]!.id;
    const miembro = (
      await ctx.pg.query<{ id: string }>(
        `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at) VALUES ($1, $2, 'x@y.z', 'encargado', 'active', now()) RETURNING id`,
        [inst, u],
      )
    ).rows[0]!.id;
    const quote = (
      await ctx.pg.query<{ id: string }>(
        `INSERT INTO b2b_quotes (institution_id, requested_by_member_id, billing_cycle, status, custom_price, valid_until, pdf_url)
         VALUES ($1, $2, 'monthly', 'approved', 1, current_date, 'a/b.pdf') RETURNING id`,
        [inst, miembro],
      )
    ).rows[0]!.id;
    const sub = (
      await ctx.pg.query<{ id: string }>(
        `INSERT INTO subscriptions (institution_id, quote_id, billing_cycle, agreed_price, status) VALUES ($1, $2, 'monthly', 1, 'active') RETURNING id`,
        [inst, quote],
      )
    ).rows[0]!.id;
    const enEscuela = (
      await ctx.pg.query<{ id: string }>(
        `INSERT INTO physical_copies (product_id, asset_code, location_status, current_subscription_id) VALUES ($1, $2, 'assigned_to_school', $3) RETURNING id`,
        [j, `T-${randomUUID()}`, sub],
      )
    ).rows[0]!.id;
    const msg = 'El ejemplar está asignado a una escuela: su ciclo se gestiona en Suscripciones.';
    expect((await post(`flota/${enEscuela}/a-stock`, {})).body.detail).toBe(msg);
    expect((await post(`flota/${enEscuela}/baja`, { motivo: 'x' })).body.detail).toBe(msg);
    expect(await estadoCopia(enEscuela)).toEqual({ location_status: 'assigned_to_school', condition_status: 'intact' });
  });

  it('baja definitiva con motivo obligatorio, en depósito o mantenimiento; auditada', async () => {
    const j = await juegoFresco();
    const rota = await copia(j, { ubicacion: 'in_maintenance', condicion: 'damaged' });
    expect((await post(`flota/${rota.id}/baja`, {})).status).toBe(422);
    const res = await post(`flota/${rota.id}/baja`, { motivo: 'Tablero partido, irreparable' });
    expect(res.status).toBe(200);
    expect(await estadoCopia(rota.id)).toEqual({ location_status: 'in_maintenance', condition_status: 'retired' });
    const audit = await ctx.pg.query<{ new_values: { motivo: string } }>(`SELECT new_values FROM audit_log WHERE action = 'physical_copy_retired' AND entity_id = $1`, [rota.id]);
    expect(audit.rows[0]!.new_values.motivo).toBe('Tablero partido, irreparable');
    expect((await post(`flota/${rota.id}/baja`, { motivo: 'otra vez' })).body.detail).toBe('El ejemplar ya está dado de baja.');
    expect((await post(`flota/${randomUUID()}/baja`, { motivo: 'x' })).status).toBe(404);
  });
});
