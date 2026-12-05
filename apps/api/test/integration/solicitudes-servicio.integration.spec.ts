import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, escenariosB2B } from './helpers/b2b';

// CU-19 (v2) · Solicitar Mantenimiento, Reposición o Jornada Especial — Encargado.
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

/** Escuela activa con un juego de 2 ejemplares (cupo de 2 jornadas, lo que emite el helper). */
async function escuela() {
  const j = await b2b.juego(`Catan Junior ${randomUUID().slice(0, 4)}`, 2);
  const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 2 }]);
  const ejemplares = await b2b.activar(admin, s.suscripcionId);
  return { ...s, juego: j, ejemplares };
}
type Esc = Awaited<ReturnType<typeof escuela>>;

const enviar = (e: Esc, body: Record<string, unknown>, token = e.encargado.token) =>
  ctx.request.post(`/api/v1/instituciones/${e.institucionId}/ludoteca/servicios`).set(bearer(token)).send(body);
const formulario = (e: Esc, token = e.encargado.token) => ctx.request.get(`/api/v1/instituciones/${e.institucionId}/ludoteca/servicios/formulario`).set(bearer(token));
const copia = async (id: string) =>
  (await ctx.pg.query<{ condition_status: string; location_status: string }>(`SELECT condition_status, location_status FROM physical_copies WHERE id = $1`, [id])).rows[0]!;
const manana = () => new Date(Date.now() + 2 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const DESC = 'Faltan tres cartas del mazo azul y un dado';

describe('CU-19 · solicitudes de servicio', () => {
  it('pasos 1–5: ejemplares de la suscripción y cupo de jornadas del período', async () => {
    const e = await escuela();
    const f = await formulario(e);
    expect(f.status).toBe(200);
    expect(f.body).toMatchObject({ estado_suscripcion: 'active', habilitado: true, cupo: { incluidas: 2, usadas: 0 } });
    expect(f.body.ejemplares).toHaveLength(2);
    expect(f.body.ejemplares[0]).toMatchObject({ ubicacion: 'assigned_to_school', condicion: 'intact', ticket_activo: null });
  });

  it('mantenimiento: ticket #N, el ejemplar queda incompleto y en la escuela, audita, avisa a Acalud y acusa al Encargado', async () => {
    const e = await escuela();
    const r = await enviar(e, { tipo: 'maintenance', ejemplar_id: e.ejemplares[0], severidad: 'incomplete', descripcion: DESC });
    expect(r.status).toBe(201);
    expect(r.body.numero).toEqual(expect.any(Number));
    expect(await copia(e.ejemplares[0]!)).toEqual({ condition_status: 'incomplete', location_status: 'assigned_to_school' });
    const t = await ctx.pg.query(`SELECT ticket_type, status, physical_copy_id FROM service_tickets WHERE ticket_number = $1`, [r.body.numero]);
    expect(t.rows[0]).toMatchObject({ ticket_type: 'maintenance', status: 'open', physical_copy_id: e.ejemplares[0] });
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'service_ticket_created' AND module = 'b2b'`)).rows.length).toBeGreaterThan(0);
    expect((await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'ticket_solicitado' AND recipient = $1`, [e.encargado.email])).rows).toHaveLength(1);
    const f = await formulario(e);
    expect(f.body.ejemplares.find((x: { id: string }) => x.id === e.ejemplares[0]).ticket_activo).toMatchObject({ numero: r.body.numero, estado: 'open' });
  });

  it('reposición: el ejemplar queda dañado y no se puede prestar (RN-04)', async () => {
    const e = await escuela();
    expect((await enviar(e, { tipo: 'replacement', ejemplar_id: e.ejemplares[0], descripcion: 'Tablero partido y piezas mojadas' })).status).toBe(201);
    expect((await copia(e.ejemplares[0]!)).condition_status).toBe('damaged');
    const docente = await b2b.miembro(e.institucionId);
    const p = await ctx.request
      .post(`/api/v1/instituciones/${e.institucionId}/ludoteca/prestamos`)
      .set(bearer(e.encargado.token))
      .send({ ejemplar_id: e.ejemplares[0], docente_miembro_id: docente.miembroId, curso: '3° A' });
    expect(p.body.type).toBe('urn:acalud:problema:ejemplar-no-disponible');
  });

  it('A3: ejemplar prestado → 409 con el texto del CU', async () => {
    const e = await escuela();
    const docente = await b2b.miembro(e.institucionId);
    await ctx.request
      .post(`/api/v1/instituciones/${e.institucionId}/ludoteca/prestamos`)
      .set(bearer(e.encargado.token))
      .send({ ejemplar_id: e.ejemplares[0], docente_miembro_id: docente.miembroId, curso: '3° A' });
    const r = await enviar(e, { tipo: 'maintenance', ejemplar_id: e.ejemplares[0], severidad: 'damaged', descripcion: DESC });
    expect(r.status).toBe(409);
    expect(r.body.detail).toBe('Primero debés registrar la devolución física del ejemplar en la ludoteca antes de reportar su mantenimiento o reposición');
  });

  it('A4 / RN-19.3: segundo ticket sobre el mismo ejemplar → 409 con el número; dos a la vez → uno solo', async () => {
    const e = await escuela();
    const r1 = await enviar(e, { tipo: 'maintenance', ejemplar_id: e.ejemplares[0], severidad: 'incomplete', descripcion: DESC });
    const r2 = await enviar(e, { tipo: 'replacement', ejemplar_id: e.ejemplares[0], descripcion: 'Ahora está completamente roto' });
    expect(r2.status).toBe(409);
    expect(r2.body).toMatchObject({ type: 'urn:acalud:problema:ticket-existente' });
    expect(r2.body.detail).toContain(`#${r1.body.numero}`);
    const [a, b] = await Promise.all([
      enviar(e, { tipo: 'replacement', ejemplar_id: e.ejemplares[1], descripcion: 'Caja aplastada por una mochila' }),
      enviar(e, { tipo: 'replacement', ejemplar_id: e.ejemplares[1], descripcion: 'Caja aplastada por una mochila' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const n = await ctx.pg.query(`SELECT 1 FROM service_tickets WHERE physical_copy_id = $1`, [e.ejemplares[1]]);
    expect(n.rows).toHaveLength(1);
  });

  it('A6: ejemplar, descripción y fecha inválidos → 422 con cada campo; nada cambia', async () => {
    const e = await escuela();
    const r = await enviar(e, { tipo: 'maintenance', descripcion: 'roto', fecha: '2020-01-01' });
    expect(r.status).toBe(422);
    expect((r.body.errores as { campo: string }[]).map((x) => x.campo)).toEqual(['ejemplar', 'severidad', 'descripcion', 'fecha']);
    expect((await ctx.pg.query(`SELECT 1 FROM service_tickets t JOIN subscriptions s ON s.id = t.subscription_id WHERE s.institution_id = $1`, [e.institucionId])).rows).toHaveLength(0);
  });

  it('A2 / A5: jornadas dentro de cupo; agotado → 409; con confirmación se envía fuera de cupo', async () => {
    const e = await escuela();
    const jornada = { tipo: 'special_workshop', fecha: manana(), descripcion: 'Jornada de juegos cooperativos para 4 cursos de 2° ciclo' };
    expect((await enviar(e, jornada)).status).toBe(201);
    expect((await enviar(e, jornada)).status).toBe(201);
    expect((await formulario(e)).body.cupo).toMatchObject({ incluidas: 2, usadas: 2 });
    const agotado = await enviar(e, jornada);
    expect(agotado.status).toBe(409);
    expect(agotado.body.detail).toBe('Tu plan actual no cuenta con jornadas especiales disponibles en este período. Podés enviar la solicitud para que Acalud cotice una jornada adicional o consultar una ampliación.');
    const extra = await enviar(e, { ...jornada, confirmar_fuera_de_cupo: true });
    expect(extra.status).toBe(201);
    const t = await ctx.pg.query<{ is_over_quota: boolean; description: string; physical_copy_id: string | null }>(
      `SELECT is_over_quota, description, physical_copy_id FROM service_tickets WHERE ticket_number = $1`,
      [extra.body.numero],
    );
    expect(t.rows[0]).toMatchObject({ is_over_quota: true, physical_copy_id: null, description: expect.stringMatching(/^\[Solicitud fuera de cupo\] /) });
    // Las fuera de cupo no consumen cupo.
    expect((await formulario(e)).body.cupo.usadas).toBe(2);
  });

  it('A1: docente → 403; suscripción en mora → 409 con el estado; listado de la escuela', async () => {
    const e = await escuela();
    await enviar(e, { tipo: 'maintenance', ejemplar_id: e.ejemplares[0], severidad: 'incomplete', descripcion: DESC });
    const docente = await b2b.miembro(e.institucionId);
    const r = await enviar(e, { tipo: 'replacement', ejemplar_id: e.ejemplares[1], descripcion: DESC }, docente.token);
    expect(r.status).toBe(403);
    expect(r.body.detail).toBe('Solo el Encargado de Ludoteca puede abrir solicitudes de servicio.');
    const l = await ctx.request.get(`/api/v1/instituciones/${e.institucionId}/ludoteca/servicios`).set(bearer(e.encargado.token));
    expect(l.body.solicitudes).toEqual([expect.objectContaining({ tipo: 'maintenance', estado: 'open', ejemplar: expect.objectContaining({ codigo: expect.any(String) }) })]);
    await ctx.pg.query(`UPDATE subscriptions SET status = 'past_due' WHERE id = $1`, [e.suscripcionId]);
    const mora = await enviar(e, { tipo: 'replacement', ejemplar_id: e.ejemplares[1], descripcion: DESC });
    expect(mora.status).toBe(409);
    expect(mora.body.detail).toBe('No se pueden abrir solicitudes de servicio: la suscripción está en mora.');
    expect((await formulario(e)).body).toMatchObject({ habilitado: false, estado_suscripcion: 'past_due' });
  });
});
