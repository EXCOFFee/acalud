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

const post = (ruta: string, body: Record<string, unknown>, token = admin) =>
  ctx.request.post(`/api/v1/admin/suscripciones${ruta}`).set(bearer(token)).send(body);

/** Ids de los N ejemplares disponibles más antiguos de cada juego de la ficha (auto-selección FIFO). */
async function fifo(suscripcionId: string): Promise<string[]> {
  const ficha = (await get(`/${suscripcionId}`)).body as { items: { cantidad: number; disponibles: { id: string }[] }[] };
  return ficha.items.flatMap((i) => i.disponibles.slice(0, i.cantidad).map((d) => d.id));
}

describe('CU-34 · activar la suscripción (pasos 6–11)', () => {
  it('aprueba el pago con el período real, asigna la flota exacta, activa, audita y avisa con el remito', async () => {
    const j1 = await b2b.juego('Fracciones', 3);
    const j2 = await b2b.juego('Geometría', 1);
    const s = await b2b.suscripcion(admin, [
      { juego: j1, cantidad: 2 },
      { juego: j2, cantidad: 1 },
    ]);
    const res = await post(`/${s.suscripcionId}/activacion`, { ejemplares: await fifo(s.suscripcionId) });
    expect(res.status).toBe(200);
    const hoy = await b2b.dia(0);
    const proximo = (await ctx.pg.query<{ d: string }>(`SELECT to_char($1::date + interval '1 month', 'YYYY-MM-DD') AS d`, [hoy])).rows[0]!.d;
    expect(res.body).toMatchObject({ numero_presupuesto: s.numero, ejemplares: 3, proximo_vencimiento: proximo });
    expect(res.body.codigos).toHaveLength(3);

    const sub = await ctx.pg.query<{ status: string; start_date: string; next_billing_date: string }>(
      `SELECT status, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(next_billing_date, 'YYYY-MM-DD') AS next_billing_date FROM subscriptions WHERE id = $1`,
      [s.suscripcionId],
    );
    expect(sub.rows[0]).toEqual({ status: 'active', start_date: hoy, next_billing_date: proximo });
    const pago = await ctx.pg.query<{ status: string; period_start: string; period_end: string; paid_at: Date | null }>(
      `SELECT status, to_char(period_start, 'YYYY-MM-DD') AS period_start, to_char(period_end, 'YYYY-MM-DD') AS period_end, paid_at
         FROM subscription_payments WHERE subscription_id = $1`,
      [s.suscripcionId],
    );
    expect(pago.rows[0]).toMatchObject({ status: 'approved', period_start: hoy, period_end: proximo });
    expect(pago.rows[0]!.paid_at).not.toBeNull();
    const copias = await ctx.pg.query<{ location_status: string }>(`SELECT location_status FROM physical_copies WHERE current_subscription_id = $1`, [s.suscripcionId]);
    expect(copias.rows.map((c) => c.location_status)).toEqual(['assigned_to_school', 'assigned_to_school', 'assigned_to_school']);
    const audit = await ctx.pg.query<{ module: string; new_values: { codigos: string[] } }>(
      `SELECT module, new_values FROM audit_log WHERE action = 'subscription_activated' AND entity_id = $1`,
      [s.suscripcionId],
    );
    expect(audit.rows[0]).toMatchObject({ module: 'backoffice' });
    expect(audit.rows[0]!.new_values.codigos).toEqual(res.body.codigos);
    const correo = await ctx.pg.query<{ subject: string }>(`SELECT subject FROM outbox_emails WHERE template = 'suscripcion_activada' AND recipient = $1`, [s.encargado.email]);
    expect(correo.rows[0]!.subject).toBe('Tu ludoteca de Acalud está activa');
    // Ya activa: no se vuelve a activar.
    expect((await post(`/${s.suscripcionId}/activacion`, { ejemplares: [randomUUID()] })).status).toBe(409);
  });

  it('fecha de inicio elegida y ciclo anual: próximo vencimiento a un año', async () => {
    const j = await b2b.juego('Anual', 1);
    const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }], { ciclo: 'annual' });
    const res = await post(`/${s.suscripcionId}/activacion`, { ejemplares: await fifo(s.suscripcionId), inicio: '2027-03-01' });
    expect(res.body.proximo_vencimiento).toBe('2028-03-01');
  });

  it('RN-34.2: cantidades distintas a lo pactado o un ejemplar de otro juego → 422', async () => {
    const j1 = await b2b.juego('Pactado', 3);
    const otro = await b2b.juego('No pactado', 1);
    const s = await b2b.suscripcion(admin, [{ juego: j1, cantidad: 2 }]);
    const ids = await fifo(s.suscripcionId);
    const menos = await post(`/${s.suscripcionId}/activacion`, { ejemplares: ids.slice(0, 1) });
    expect(menos.status).toBe(422);
    expect(menos.body.detail).toBe('Pactado: seleccionaste 1 y el presupuesto pide 2.');
    const ajeno = (await ctx.pg.query<{ id: string }>(`SELECT id FROM physical_copies WHERE product_id = $1`, [otro])).rows[0]!.id;
    expect((await post(`/${s.suscripcionId}/activacion`, { ejemplares: [...ids, ajeno] })).body.detail).toMatch(/No pactado, que no está en el presupuesto\.$/);
    expect((await post(`/${s.suscripcionId}/activacion`, { ejemplares: [ids[0], ids[0]] })).status).toBe(422);
  });

  it('A2: si no alcanza la flota, bloquea indicando cuántos faltan', async () => {
    const j = await b2b.juego('Escaso', 1);
    const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 3 }]);
    const res = await post(`/${s.suscripcionId}/activacion`, { ejemplares: await fifo(s.suscripcionId) });
    expect(res.status).toBe(409);
    expect(res.body.type).toBe('urn:acalud:problema:flota-insuficiente-activacion');
    expect(res.body.detail).toBe('Faltan 2 ejemplares en depósito de Escaso. Ingresá un lote o reasigná stock B2C en Inventario.');
  });

  it('A7: dos activaciones que eligen el mismo ejemplar → una sola lo asigna; la otra indica el código', async () => {
    const j = await b2b.juego('Disputado', 1);
    const a = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }]);
    const b = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }]);
    const ids = await fifo(a.suscripcionId);
    const [r1, r2] = await Promise.all([post(`/${a.suscripcionId}/activacion`, { ejemplares: ids }), post(`/${b.suscripcionId}/activacion`, { ejemplares: ids })]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const perdedor = r1.status === 409 ? r1 : r2;
    // El perdedor ve el ejemplar tomado (A7) o, si ya no queda ninguno, la falta de flota (A2).
    expect(['urn:acalud:problema:ejemplares-no-disponibles', 'urn:acalud:problema:flota-insuficiente-activacion']).toContain(perdedor.body.type);
    const ganador = r1.status === 200 ? a : b;
    const perdio = r1.status === 200 ? b : a;
    const asignado = await ctx.pg.query<{ current_subscription_id: string }>(`SELECT current_subscription_id FROM physical_copies WHERE id = $1`, [ids[0]]);
    expect(asignado.rows[0]!.current_subscription_id).toBe(ganador.suscripcionId);
    const estados = await ctx.pg.query<{ id: string; status: string }>(`SELECT id, status FROM subscriptions WHERE id = ANY($1::uuid[])`, [[a.suscripcionId, b.suscripcionId]]);
    expect(Object.fromEntries(estados.rows.map((r) => [r.id, r.status]))).toEqual({ [ganador.suscripcionId]: 'active', [perdio.suscripcionId]: 'pending_payment' });
  });

  it('A2: rechazar el comprobante con motivo; la suscripción sigue pendiente y no se puede activar sin pago vigente', async () => {
    const j = await b2b.juego('Rechazo', 1);
    const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }]);
    const pago = (await get(`/${s.suscripcionId}`)).body.pagos[0] as { id: string };
    expect((await post(`/${s.suscripcionId}/pagos/${pago.id}/rechazo`, {})).status).toBe(422);
    const res = await post(`/${s.suscripcionId}/pagos/${pago.id}/rechazo`, { motivo: 'El monto transferido no coincide' });
    expect(res.status).toBe(204);
    const p = await ctx.pg.query<{ status: string; rejection_reason: string }>(`SELECT status, rejection_reason FROM subscription_payments WHERE id = $1`, [pago.id]);
    expect(p.rows[0]).toEqual({ status: 'rejected', rejection_reason: 'El monto transferido no coincide' });
    expect((await get(`/${s.suscripcionId}`)).body.estado).toBe('pending_payment');
    expect((await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'pago_b2b_rechazado' AND recipient = $1`, [s.encargado.email])).rows).toHaveLength(1);
    expect((await post(`/${s.suscripcionId}/pagos/${pago.id}/rechazo`, { motivo: 'otra vez' })).status).toBe(409);
    const sinPago = await post(`/${s.suscripcionId}/activacion`, { ejemplares: await fifo(s.suscripcionId) });
    expect(sinPago.status).toBe(409);
    expect(sinPago.body.detail).toBe('El pago inicial está rechazado: hay que esperar el nuevo comprobante de la escuela para activar la suscripción.');
  });
});

describe('CU-34 · A6 renovaciones y mora', () => {
  const PDF = Buffer.from('%PDF-1.4\n% renovacion\n%%EOF\n');

  /** Suscripción activa (pasos 6–11) con el comprobante de renovación ya informado por la escuela (CU-37). */
  async function activaConRenovacion() {
    const j = await b2b.juego('Renovable', 1);
    const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }]);
    expect((await post(`/${s.suscripcionId}/activacion`, { ejemplares: await fifo(s.suscripcionId) })).status).toBe(200);
    const inf = await ctx.request
      .post(`/api/v1/instituciones/${s.institucionId}/suscripcion/pagos`)
      .set(bearer(s.encargado.token))
      .field('metodo', 'transfer')
      .attach('comprobante', PDF, 'r.pdf');
    expect(inf.status).toBe(201);
    return { ...s, pagoRenovacion: inf.body.pago_id as string, finPeriodo: inf.body.periodo_fin as string };
  }

  const estadoSub = async (id: string) =>
    (
      await ctx.pg.query<{ status: string; next_billing_date: string }>(
        `SELECT status, to_char(next_billing_date, 'YYYY-MM-DD') AS next_billing_date FROM subscriptions WHERE id = $1`,
        [id],
      )
    ).rows[0]!;

  it('aprobar la renovación extiende el vencimiento hasta el fin del período pagado', async () => {
    const s = await activaConRenovacion();
    const res = await post(`/${s.suscripcionId}/pagos/${s.pagoRenovacion}/aprobacion`, {});
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ proximo_vencimiento: s.finPeriodo, reactivada: false });
    expect(await estadoSub(s.suscripcionId)).toEqual({ status: 'active', next_billing_date: s.finPeriodo });
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'subscription_renewal_approved' AND entity_id = $1`, [s.suscripcionId])).rows).toHaveLength(1);
    expect((await post(`/${s.suscripcionId}/pagos/${s.pagoRenovacion}/aprobacion`, {})).status).toBe(409); // ya revisado
  });

  it('mora: active → past_due; al aprobar el pago vuelve a active', async () => {
    const s = await activaConRenovacion();
    expect((await post(`/${s.suscripcionId}/mora`, {})).status).toBe(204);
    expect((await estadoSub(s.suscripcionId)).status).toBe('past_due');
    expect((await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'suscripcion_en_mora' AND recipient = $1`, [s.encargado.email])).rows).toHaveLength(1);
    expect((await post(`/${s.suscripcionId}/mora`, {})).body.detail).toBe('Solo una suscripción activa puede pasar a mora.');

    const res = await post(`/${s.suscripcionId}/pagos/${s.pagoRenovacion}/aprobacion`, {});
    expect(res.body.reactivada).toBe(true);
    expect((await estadoSub(s.suscripcionId)).status).toBe('active');
  });

  it('el pago inicial no se aprueba como renovación: se aprueba al activar', async () => {
    const j = await b2b.juego('Inicial', 1);
    const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }]);
    const pago = (await get(`/${s.suscripcionId}`)).body.pagos[0] as { id: string };
    const res = await post(`/${s.suscripcionId}/pagos/${pago.id}/aprobacion`, {});
    expect(res.status).toBe(409);
    expect(res.body.detail).toBe('El pago inicial se aprueba al activar la suscripción, asignando los ejemplares.');
  });
});

describe('CU-34 · RNF-01 "vence pronto" (decisión del usuario: 15 días)', () => {
  it('a 15 días o menos se destaca; a 16, no', async () => {
    const j = await b2b.juego('Vencimientos', 2);
    const sufijo = randomUUID().slice(0, 6);
    const a = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }], { nombre: `Escuela Vence ${sufijo} A` });
    const b = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }], { nombre: `Escuela Vence ${sufijo} B` });
    for (const [s, dias] of [[a, 15], [b, 16]] as const) {
      await ctx.pg.query(`UPDATE subscription_payments SET status = 'approved', paid_at = now() WHERE subscription_id = $1`, [s.suscripcionId]);
      await ctx.pg.query(
        `UPDATE subscriptions SET status = 'active', start_date = current_date,
                next_billing_date = (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + $2::int WHERE id = $1`,
        [s.suscripcionId, dias],
      );
    }
    const res = await get('', { institucion: `Vence ${sufijo}` });
    const alerta = Object.fromEntries(res.body.datos.map((f: { id: string; alerta: string | null }) => [f.id, f.alerta]));
    expect(alerta).toEqual({ [a.suscripcionId]: 'vence_pronto', [b.suscripcionId]: null });
  });
});
