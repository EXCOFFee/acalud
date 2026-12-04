import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, escenariosB2B } from './helpers/b2b';

// CU-34 (v2) A3 / A4 · Tickets de mantenimiento, reposición y jornadas — Backoffice.
// Los tickets los crea la escuela en CU-19 (todavía no implementado): acá se insertan por SQL.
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

/** Suscripción activa con `copias` ejemplares asignados (CU-17 → 33 → 18 → 34). */
async function activa(copias = 2) {
  const j = await b2b.juego(`Juego ${randomUUID().slice(0, 5)}`, copias + 2);
  const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: copias }]);
  const ficha = (await api('get', `/suscripciones/${s.suscripcionId}`)).body as { items: { cantidad: number; disponibles: { id: string }[] }[] };
  const ids = ficha.items.flatMap((i) => i.disponibles.slice(0, i.cantidad).map((d) => d.id));
  expect((await api('post', `/suscripciones/${s.suscripcionId}/activacion`, { ejemplares: ids })).status).toBe(200);
  return { ...s, juego: j, asignados: ids };
}

async function ticket(suscripcionId: string, tipo: string, copia: string | null = null): Promise<string> {
  return (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO service_tickets (subscription_id, physical_copy_id, ticket_type, description) VALUES ($1, $2, $3, 'Falta una pieza del tablero') RETURNING id`,
      [suscripcionId, copia, tipo],
    )
  ).rows[0]!.id;
}

const estadoTicket = async (id: string) =>
  (await ctx.pg.query<{ status: string; scheduled_date: string | null; resolution_notes: string | null }>(
    `SELECT status, to_char(scheduled_date, 'YYYY-MM-DD') AS scheduled_date, resolution_notes FROM service_tickets WHERE id = $1`,
    [id],
  )).rows[0]!;

describe('CU-34 · bandeja y ciclo del ticket (A3, A4)', () => {
  it('bandeja: abiertos primero; los de recupero no aparecen salvo que se pidan', async () => {
    const s = await activa(1);
    const mant = await ticket(s.suscripcionId, 'maintenance', s.asignados[0]!);
    const ret = await ticket(s.suscripcionId, 'retrieval');
    const res = await api('get', '/tickets', { tamanio: 100 });
    expect(res.status).toBe(200);
    const ids = res.body.datos.map((t: { id: string }) => t.id);
    expect(ids).toContain(mant);
    expect(ids).not.toContain(ret);
    expect((await api('get', '/tickets', { tipo: 'retrieval', tamanio: 100 })).body.datos.map((t: { id: string }) => t.id)).toContain(ret);
    const det = await api('get', `/tickets/${mant}`);
    expect(det.body).toMatchObject({ tipo: 'maintenance', estado: 'open', ejemplar: { en_la_escuela: true, ubicacion: 'assigned_to_school' } });
  });

  it('A4: agendar la jornada avisa a la escuela; cerrarla con notas audita special_workshop_completed', async () => {
    const s = await activa(1);
    const t = await ticket(s.suscripcionId, 'special_workshop');
    expect((await api('post', `/tickets/${t}/agenda`, { fecha: '2027-04-15' })).status).toBe(204);
    expect(await estadoTicket(t)).toMatchObject({ status: 'scheduled', scheduled_date: '2027-04-15' });
    const correo = await ctx.pg.query<{ subject: string }>(`SELECT subject FROM outbox_emails WHERE template = 'ticket_actualizado' AND recipient = $1`, [s.encargado.email]);
    expect(correo.rows.map((r) => r.subject)).toContain('Jornada especial agendada');

    expect((await api('post', `/tickets/${t}/resolucion`, { estado: 'closed' })).status).toBe(422); // notas obligatorias
    expect((await api('post', `/tickets/${t}/resolucion`, { estado: 'closed', notas: 'Jornada con 3 cursos de 4.º grado' })).status).toBe(204);
    expect(await estadoTicket(t)).toMatchObject({ status: 'closed', resolution_notes: 'Jornada con 3 cursos de 4.º grado' });
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'special_workshop_completed' AND entity_id = $1`, [t])).rows).toHaveLength(1);
    // Cerrado: ya no se opera.
    expect((await api('post', `/tickets/${t}/agenda`, { fecha: '2027-05-01' })).body.detail).toBe('El ticket está cerrado.');
  });

  it('A3: open → scheduled → in_progress → resolved, auditado y avisado', async () => {
    const s = await activa(1);
    const t = await ticket(s.suscripcionId, 'maintenance', s.asignados[0]!);
    expect((await api('post', `/tickets/${t}/agenda`, { fecha: '2027-03-10' })).status).toBe(204);
    expect((await api('post', `/tickets/${t}/en-curso`)).status).toBe(204);
    expect((await estadoTicket(t)).status).toBe('in_progress');
    expect((await api('post', `/tickets/${t}/agenda`, { fecha: '2027-03-11' })).status).toBe(409); // ya en curso
    expect((await api('post', `/tickets/${t}/resolucion`, { estado: 'resolved', notas: 'Se repuso la pieza' })).status).toBe(204);
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'service_ticket_resolved' AND entity_id = $1`, [t])).rows).toHaveLength(1);
  });

  it('un ticket de recupero no se opera desde acá; sin rol admin → 403; inexistente → 404', async () => {
    const s = await activa(1);
    const ret = await ticket(s.suscripcionId, 'retrieval');
    expect((await api('post', `/tickets/${ret}/en-curso`)).body.detail).toBe('El recupero se gestiona en Recuperos y Cierres.');
    expect((await api('get', '/tickets', {}, (await b2b.cuenta()).token)).status).toBe(403);
    expect((await api('get', `/tickets/${randomUUID()}`)).status).toBe(404);
  });
});

describe('CU-34 · A3 movimientos de ejemplares por mantenimiento o reposición', () => {
  const copia = async (id: string) =>
    (await ctx.pg.query<{ location_status: string; condition_status: string; current_subscription_id: string | null }>(
      `SELECT location_status, condition_status, current_subscription_id FROM physical_copies WHERE id = $1`,
      [id],
    )).rows[0]!;

  it('retirar el averiado → mantenimiento; asignar reemplazo del mismo juego; reingresar el reparado', async () => {
    const s = await activa(1);
    const original = s.asignados[0]!;
    await ctx.pg.query(`UPDATE physical_copies SET condition_status = 'damaged' WHERE id = $1`, [original]);
    const t = await ticket(s.suscripcionId, 'replacement', original);

    const ret = await api('post', `/tickets/${t}/retiro-ejemplar`);
    expect(ret.status).toBe(200);
    expect(await copia(original)).toEqual({ location_status: 'in_maintenance', condition_status: 'damaged', current_subscription_id: null });
    expect((await api('post', `/tickets/${t}/retiro-ejemplar`)).body.detail).toBe('El ejemplar ya no está en la escuela.');

    const det = (await api('get', `/tickets/${t}`)).body as { reemplazos_disponibles: { id: string; codigo: string }[] };
    const reemplazo = det.reemplazos_disponibles[0]!;
    const asig = await api('post', `/tickets/${t}/reemplazo`, { ejemplar_id: reemplazo.id });
    expect(asig.status).toBe(200);
    expect(asig.body).toEqual({ codigo: reemplazo.codigo });
    expect(await copia(reemplazo.id)).toMatchObject({ location_status: 'assigned_to_school', current_subscription_id: s.suscripcionId });
    expect((await api('post', `/tickets/${t}/reemplazo`, { ejemplar_id: reemplazo.id })).body.detail).toBe(`${reemplazo.codigo} ya no está disponible en depósito: elegí otro.`);

    const rein = await api('post', `/tickets/${t}/reingreso`);
    expect(rein.status).toBe(200);
    expect(await copia(original)).toEqual({ location_status: 'assigned_to_school', condition_status: 'intact', current_subscription_id: s.suscripcionId });
    const acciones = await ctx.pg.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE action IN ('physical_copy_withdrawn_to_maintenance', 'physical_copy_replacement_assigned', 'physical_copy_returned_repaired')
          AND new_values->>'ticket' = $1 ORDER BY created_at`,
      [t],
    );
    expect(acciones.rows.map((r) => r.action)).toEqual(['physical_copy_withdrawn_to_maintenance', 'physical_copy_replacement_assigned', 'physical_copy_returned_repaired']);
  });

  it('un ejemplar prestado a un docente no se retira; el reemplazo tiene que ser del mismo juego', async () => {
    const s = await activa(1);
    const original = s.asignados[0]!;
    await ctx.pg.query(`UPDATE physical_copies SET location_status = 'on_loan' WHERE id = $1`, [original]);
    const t = await ticket(s.suscripcionId, 'maintenance', original);
    expect((await api('post', `/tickets/${t}/retiro-ejemplar`)).body.detail).toBe('El ejemplar está prestado a un docente: hay que esperar su devolución.');

    const otroJuego = await b2b.juego('Otro juego', 1);
    const ajeno = (await ctx.pg.query<{ id: string }>(`SELECT id FROM physical_copies WHERE product_id = $1`, [otroJuego])).rows[0]!.id;
    expect((await api('post', `/tickets/${t}/reemplazo`, { ejemplar_id: ajeno })).body.detail).toMatch(/^El reemplazo tiene que ser del mismo juego/);
  });

  it('una jornada no mueve ejemplares', async () => {
    const s = await activa(1);
    const t = await ticket(s.suscripcionId, 'special_workshop');
    expect((await api('post', `/tickets/${t}/reingreso`)).body.detail).toBe('Solo los tickets de mantenimiento o reposición mueven ejemplares.');
  });
});
