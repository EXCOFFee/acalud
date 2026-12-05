import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, escenariosB2B } from './helpers/b2b';

// CU-20 (v2) · Solicitar Cancelación de Suscripción — Encargado.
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

/** Escuela activa con 3 ejemplares de un juego. */
async function escuela() {
  const j = await b2b.juego(`Dixit ${randomUUID().slice(0, 4)}`, 3);
  const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 3 }]);
  const ejemplares = await b2b.activar(admin, s.suscripcionId);
  return { ...s, ejemplares };
}
type Esc = { institucionId: string; encargado: { token: string; email: string } };

const manana = () => new Date(Date.now() + 2 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const pedido = () => ({ motivo: 'bajo_uso', detalle: '', fecha: manana(), horario: 'Martes de 9 a 12', contacto: 'Secretaría, interno 12', confirmacion: true });
const ruta = (e: Esc, sufijo = 'cancelacion') => `/api/v1/instituciones/${e.institucionId}/suscripcion/${sufijo}`;
const ver = (e: Esc, token = e.encargado.token) => ctx.request.get(ruta(e)).set(bearer(token));
const confirmar = (e: Esc, body: Record<string, unknown> = pedido(), token = e.encargado.token) => ctx.request.post(ruta(e)).set(bearer(token)).send(body);
const estadoSub = async (id: string) => (await ctx.pg.query<{ status: string }>(`SELECT status FROM subscriptions WHERE id = $1`, [id])).rows[0]!.status;
const prestar = (e: Esc, ejemplar: string, miembro: string) =>
  ctx.request.post(`/api/v1/instituciones/${e.institucionId}/ludoteca/prestamos`).set(bearer(e.encargado.token)).send({ ejemplar_id: ejemplar, docente_miembro_id: miembro, curso: '4° B' });

describe('CU-20 · solicitar cancelación', () => {
  it('pasos 1–4: inventario a restituir, sin préstamos pendientes y los 6 motivos', async () => {
    const e = await escuela();
    const v = await ver(e);
    expect(v.status).toBe(200);
    expect(v.body.suscripcion).toMatchObject({ estado: 'active', ciclo: 'monthly' });
    expect(v.body.ejemplares).toHaveLength(3);
    expect(v.body.ejemplares[0]).toMatchObject({ codigo: expect.any(String), condicion: 'intact' });
    expect(v.body.prestamos_abiertos).toEqual([]);
    expect(v.body.retiro).toBeNull();
    expect(v.body.motivos.map((m: { valor: string }) => m.valor)).toEqual(['presupuesto', 'bajo_uso', 'cambio_pi', 'insatisfaccion', 'otro_proveedor', 'otro']);
  });

  it('pasos 8–11: baja, ticket de retiro con el acta al 100 %, ejemplares pendientes de retiro, audita, avisa y acusa', async () => {
    const e = await escuela();
    const r = await confirmar(e);
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ numero: expect.any(Number), ejemplares: 3 });
    expect(await estadoSub(e.suscripcionId)).toBe('cancellation_requested');
    const t = await ctx.pg.query<{ id: string; ticket_type: string; status: string; description: string; fecha: string }>(
      `SELECT id, ticket_type, status, description, to_char(scheduled_date, 'YYYY-MM-DD') AS fecha FROM service_tickets WHERE ticket_number = $1`,
      [r.body.numero],
    );
    expect(t.rows[0]).toMatchObject({ ticket_type: 'retrieval', status: 'open', fecha: manana() });
    expect(t.rows[0]!.description).toContain('Motivo: Bajo uso de la ludoteca por los docentes.');
    expect(t.rows[0]!.description).toContain('Contacto en la escuela: Secretaría, interno 12.');
    const items = await ctx.pg.query(`SELECT 1 FROM retrieval_items WHERE service_ticket_id = $1 AND verified_at IS NULL`, [t.rows[0]!.id]);
    expect(items.rows).toHaveLength(3);
    const copias = await ctx.pg.query<{ location_status: string }>(`SELECT DISTINCT location_status FROM physical_copies WHERE current_subscription_id = $1`, [e.suscripcionId]);
    expect(copias.rows).toEqual([{ location_status: 'pending_retrieval' }]);
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'subscription_cancellation_requested' AND entity_id = $1`, [e.suscripcionId])).rows).toHaveLength(1);
    expect((await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'baja_solicitada' AND recipient = $1`, [e.encargado.email])).rows).toHaveLength(1);
    expect((await ctx.pg.query(`SELECT 1 FROM notifications WHERE type = 'subscription_cancellation_requested' AND related_entity_id = $1`, [t.rows[0]!.id])).rows.length).toBeGreaterThan(0);
    // Paso 11: nuevos préstamos bloqueados.
    const docente = await b2b.miembro(e.institucionId);
    expect((await prestar(e, e.ejemplares[0]!, docente.miembroId)).status).toBeGreaterThanOrEqual(400);
    // La vista muestra la baja en curso con el progreso del acta.
    expect((await ver(e)).body.retiro).toMatchObject({ numero: r.body.numero, estado: 'open', total: 3, verificados: 0 });
  });

  it('encadena con CU-34: Acalud coordina el retiro, verifica el acta y cierra', async () => {
    const e = await escuela();
    const r = await confirmar(e);
    const ticket = (await ctx.pg.query<{ id: string }>(`SELECT id FROM service_tickets WHERE ticket_number = $1`, [r.body.numero])).rows[0]!.id;
    const adm = (m: 'post', p: string, b: Record<string, unknown> = {}) => ctx.request[m](`/api/v1/admin/recuperos/${ticket}${p}`).set(bearer(admin)).send(b);
    expect((await adm('post', '/coordinacion', { fecha: '2027-12-15' })).status).toBe(204);
    expect(await estadoSub(e.suscripcionId)).toBe('retrieving');
    const items = (await ctx.pg.query<{ id: string }>(`SELECT id FROM retrieval_items WHERE service_ticket_id = $1`, [ticket])).rows;
    for (const i of items) expect((await adm('post', `/items/${i.id}`, { condicion: 'intact' })).status).toBe(204);
    expect((await adm('post', '/cierre')).status).toBeLessThan(300);
    expect(await estadoSub(e.suscripcionId)).toBe('closed');
    const fin = await confirmar(e);
    expect(fin.status).toBe(409);
    expect(fin.body.detail).toBe('La suscripción ya fue finalizada.');
  });

  it('A2: con la baja en curso → 409 con el número del ticket; dos pedidos a la vez → uno solo', async () => {
    const e = await escuela();
    const [a, b] = await Promise.all([confirmar(e), confirmar(e)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const ok = a.status === 201 ? a : b;
    const otra = a.status === 201 ? b : a;
    expect(otra.body).toMatchObject({ type: 'urn:acalud:problema:baja-en-curso', detail: `Ya existe un proceso de baja en curso (Ticket #${ok.body.numero}).` });
    expect((await ctx.pg.query(`SELECT 1 FROM service_tickets WHERE subscription_id = $1 AND ticket_type = 'retrieval'`, [e.suscripcionId])).rows).toHaveLength(1);
  });

  it('A3: préstamo abierto → 409 con el texto del CU y la vista lista el préstamo; nada cambia', async () => {
    const e = await escuela();
    const docente = await b2b.miembro(e.institucionId);
    expect((await prestar(e, e.ejemplares[0]!, docente.miembroId)).status).toBe(201);
    const v = await ver(e);
    expect(v.body.prestamos_abiertos).toEqual([expect.objectContaining({ codigo: expect.any(String), docente: expect.any(String) })]);
    const r = await confirmar(e);
    expect(r.status).toBe(409);
    expect(r.body.type).toBe('urn:acalud:problema:prestamos-abiertos');
    expect(r.body.detail).toContain('Para iniciar la cancelación primero debés registrar la devolución física de todos los ejemplares prestados a docentes');
    expect(await estadoSub(e.suscripcionId)).toBe('active');
  });

  it('A5: campos inválidos → 422 por campo; nada cambia', async () => {
    const e = await escuela();
    const r = await confirmar(e, { motivo: 'otro', detalle: 'no', fecha: '2020-01-01', horario: '', contacto: '', confirmacion: false });
    expect(r.status).toBe(422);
    expect((r.body.errores as { campo: string }[]).map((x) => x.campo)).toEqual(['detalle', 'fecha', 'horario', 'contacto', 'confirmacion']);
    expect(await estadoSub(e.suscripcionId)).toBe('active');
  });

  it('A1: docente → 403 con el texto del CU', async () => {
    const e = await escuela();
    const docente = await b2b.miembro(e.institucionId);
    const r = await confirmar(e, pedido(), docente.token);
    expect(r.status).toBe(403);
    expect(r.body.detail).toBe('Solo el Encargado Institucional puede solicitar la cancelación del servicio.');
    expect((await ver(e, docente.token)).status).toBe(403);
  });

  it('A2 (pending_payment): no admite acta; se cancela el alta sin retiro y avisa a Acalud', async () => {
    const j = await b2b.juego(`Uno ${randomUUID().slice(0, 4)}`, 1);
    const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 1 }]);
    expect((await confirmar(s)).body.type).toBe('urn:acalud:problema:alta-pendiente');
    const r = await ctx.request.post(ruta(s, 'cancelacion-alta')).set(bearer(s.encargado.token));
    expect(r.status).toBe(204);
    expect(await estadoSub(s.suscripcionId)).toBe('cancelled');
    expect((await ctx.pg.query(`SELECT 1 FROM service_tickets WHERE subscription_id = $1`, [s.suscripcionId])).rows).toHaveLength(0);
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'subscription_pending_cancelled' AND entity_id = $1`, [s.suscripcionId])).rows).toHaveLength(1);
    expect((await ctx.request.post(ruta(s, 'cancelacion-alta')).set(bearer(s.encargado.token))).status).toBe(409);
  });
});
