import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, escenariosB2B } from './helpers/b2b';

// CU-34 (v2) A5 · Retiro, conciliación del Acta de Recupero (RN-11) y cierre — Backoffice.
// La baja y el acta las crea CU-20; acá se preparan por SQL para aislar el Backoffice (el encadenado real está en cancelacion.integration.spec.ts).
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

const api = (metodo: 'get' | 'post', ruta: string, body: Record<string, unknown> = {}, token = admin) =>
  metodo === 'get'
    ? ctx.request.get(`/api/v1/admin${ruta}`).query(body).set(bearer(token))
    : ctx.request.post(`/api/v1/admin${ruta}`).set(bearer(token)).send(body);

/** Suscripción activa con 3 ejemplares, baja solicitada y acta precargada (un ítem por ejemplar). */
async function conBajaSolicitada() {
  const j = await b2b.juego(`Juego ${randomUUID().slice(0, 5)}`, 3);
  const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 3 }]);
  const ficha = (await api('get', `/suscripciones/${s.suscripcionId}`)).body as { items: { disponibles: { id: string }[] }[] };
  const ids = ficha.items[0]!.disponibles.map((d) => d.id);
  expect((await api('post', `/suscripciones/${s.suscripcionId}/activacion`, { ejemplares: ids })).status).toBe(200);
  await ctx.pg.query(`UPDATE subscriptions SET status = 'cancellation_requested' WHERE id = $1`, [s.suscripcionId]);
  const ticket = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO service_tickets (subscription_id, ticket_type, description) VALUES ($1, 'retrieval', 'Baja del servicio') RETURNING id`,
      [s.suscripcionId],
    )
  ).rows[0]!.id;
  const items: string[] = [];
  for (const c of ids) {
    items.push(
      (await ctx.pg.query<{ id: string }>(`INSERT INTO retrieval_items (service_ticket_id, physical_copy_id) VALUES ($1, $2) RETURNING id`, [ticket, c])).rows[0]!.id,
    );
  }
  return { ...s, ticket, copias: ids, items };
}

const copia = async (id: string) =>
  (await ctx.pg.query<{ location_status: string; condition_status: string; current_subscription_id: string | null }>(
    `SELECT location_status, condition_status, current_subscription_id FROM physical_copies WHERE id = $1`,
    [id],
  )).rows[0]!;
const estadoSub = async (id: string) => (await ctx.pg.query<{ status: string }>(`SELECT status FROM subscriptions WHERE id = $1`, [id])).rows[0]!.status;

describe('CU-34 · A5 retiro, acta de recupero y cierre', () => {
  it('flujo completo: coordinar → verificar cada ejemplar (intacto, dañado, faltante) → cerrar con acta', async () => {
    const s = await conBajaSolicitada();
    // La bandeja muestra el avance 0 / 3.
    const bandeja = await api('get', '/recuperos', { tamanio: 100 });
    expect(bandeja.body.datos.find((r: { ticket_id: string }) => r.ticket_id === s.ticket)).toMatchObject({ verificados: 0, total: 3, estado_suscripcion: 'cancellation_requested' });

    expect((await api('post', `/recuperos/${s.ticket}/items/${s.items[0]}`, { condicion: 'intact' })).body.detail).toBe('Primero coordiná la fecha del retiro.');
    expect((await api('post', `/recuperos/${s.ticket}/coordinacion`, { fecha: '2027-12-15' })).status).toBe(204);
    expect(await estadoSub(s.suscripcionId)).toBe('retrieving');

    expect((await api('post', `/recuperos/${s.ticket}/items/${s.items[0]}`, { condicion: 'intact' })).status).toBe(204);
    expect((await api('post', `/recuperos/${s.ticket}/items/${s.items[1]}`, { condicion: 'damaged', notas: 'Caja rota', cargo: 0 })).status).toBe(204);
    // RN-11: con un ítem pendiente no se cierra.
    const temprano = await api('post', `/recuperos/${s.ticket}/cierre`);
    expect(temprano.status).toBe(409);
    expect(temprano.body.type).toBe('urn:acalud:problema:acta-incompleta');
    expect(temprano.body.detail).toBe('No se puede cerrar la suscripción: restan conciliar 1 ítem del acta sin verificar y 1 ejemplar todavía vinculado a la suscripción.');

    expect((await api('post', `/recuperos/${s.ticket}/items/${s.items[2]}`, { condicion: 'missing', notas: 'No apareció', cargo: 15000 })).status).toBe(204);
    expect(await copia(s.copias[0]!)).toEqual({ location_status: 'warehouse', condition_status: 'intact', current_subscription_id: null });
    expect(await copia(s.copias[1]!)).toEqual({ location_status: 'in_maintenance', condition_status: 'damaged', current_subscription_id: null });
    expect(await copia(s.copias[2]!)).toEqual({ location_status: 'lost', condition_status: 'retired', current_subscription_id: null }); // V4
    expect((await api('post', `/recuperos/${s.ticket}/items/${s.items[0]}`, { condicion: 'intact' })).body.detail).toBe('Ese ejemplar ya está verificado en el acta.');

    const cierre = await api('post', `/recuperos/${s.ticket}/cierre`);
    expect(cierre.status).toBe(200);
    expect(cierre.body).toEqual({ ejemplares: 3, cargo_total: 15000 });
    expect(await estadoSub(s.suscripcionId)).toBe('closed');
    const audit = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'subscription_closed_with_retrieval' AND entity_id = $1`, [s.suscripcionId]);
    expect(audit.rows).toHaveLength(1);
    const acta = await ctx.pg.query<{ subject: string }>(`SELECT subject FROM outbox_emails WHERE template = 'acta_recupero' AND recipient = $1`, [s.encargado.email]);
    expect(acta.rows[0]!.subject).toBe('Acta de Recupero y cierre de la suscripción');
    expect((await api('post', `/recuperos/${s.ticket}/cierre`)).body.detail).toBe('El acta ya está cerrada.');
  });

  it('un ejemplar prestado a un docente no se verifica hasta su devolución', async () => {
    const s = await conBajaSolicitada();
    await api('post', `/recuperos/${s.ticket}/coordinacion`, { fecha: '2027-12-15' });
    await ctx.pg.query(`UPDATE physical_copies SET location_status = 'on_loan' WHERE id = $1`, [s.copias[0]]);
    const res = await api('post', `/recuperos/${s.ticket}/items/${s.items[0]}`, { condicion: 'intact' });
    expect(res.status).toBe(409);
    expect(res.body.detail).toMatch(/figura prestado a un docente: registrá la devolución antes de verificarlo\.$/);
  });

  it('la coordinación exige la baja solicitada; cargo negativo → 422; la base es la última barrera (RN-11)', async () => {
    const s = await conBajaSolicitada();
    await ctx.pg.query(`UPDATE subscriptions SET status = 'active' WHERE id = $1`, [s.suscripcionId]);
    expect((await api('post', `/recuperos/${s.ticket}/coordinacion`, { fecha: '2027-12-15' })).body.detail).toBe('El retiro se coordina sobre una suscripción con la baja solicitada.');
    await ctx.pg.query(`UPDATE subscriptions SET status = 'cancellation_requested' WHERE id = $1`, [s.suscripcionId]);
    await api('post', `/recuperos/${s.ticket}/coordinacion`, { fecha: '2027-12-15' });
    expect((await api('post', `/recuperos/${s.ticket}/items/${s.items[0]}`, { condicion: 'intact', cargo: -1 })).status).toBe(422);
    await expect(ctx.pg.query(`UPDATE subscriptions SET status = 'closed' WHERE id = $1`, [s.suscripcionId])).rejects.toThrow(/RN-03|RN-11/);
  });
});
