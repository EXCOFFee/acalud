import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, escenariosB2B } from './helpers/b2b';

// CU-23 (v2) · Registrar Préstamo Físico de Ejemplar — Encargado.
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

/** Escuela con ludoteca activa de un juego con 2 ejemplares y un docente activo. */
async function escuela() {
  const j = await b2b.juego(`Fracciones ${randomUUID().slice(0, 4)}`, 2);
  const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 2 }]);
  const ejemplares = await b2b.activar(admin, s.suscripcionId);
  const docente = await b2b.miembro(s.institucionId);
  return { ...s, juego: j, ejemplares, docente };
}

const prestar = (e: Awaited<ReturnType<typeof escuela>>, body: Record<string, unknown>, token = e.encargado.token) =>
  ctx.request.post(`/api/v1/instituciones/${e.institucionId}/ludoteca/prestamos`).set(bearer(token)).send({
    ejemplar_id: e.ejemplares[0],
    docente_miembro_id: e.docente.miembroId,
    curso: '4.º A Primaria',
    ...body,
  });
const copia = async (id: string) => (await ctx.pg.query<{ location_status: string }>(`SELECT location_status FROM physical_copies WHERE id = $1`, [id])).rows[0]!.location_status;

describe('CU-23 · registrar préstamo físico (pasos 1–10)', () => {
  it('formulario: ejemplares en estantería y docentes activos (incluido el encargado, A5)', async () => {
    const e = await escuela();
    const res = await ctx.request.get(`/api/v1/instituciones/${e.institucionId}/ludoteca/prestamos/formulario`).set(bearer(e.encargado.token));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado_suscripcion: 'active', prestamos_habilitados: true });
    expect(res.body.ejemplares).toHaveLength(2);
    expect(res.body.docentes.map((d: { rol: string }) => d.rol).sort()).toEqual(['docente', 'encargado']);
  });

  it('registra el préstamo: on_loan, audita, avisa al docente y aparece en los abiertos y en el catálogo', async () => {
    const e = await escuela();
    const res = await prestar(e, {});
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ prestamo_id: expect.any(String), curso: '4.º A Primaria', docente: 'Elena Encargada', codigo: expect.stringMatching(/^ACA-/) });
    expect(await copia(e.ejemplares[0]!)).toBe('on_loan');
    const l = await ctx.pg.query<{ handled_by_member_id: string; teacher_member_id: string; returned_at: Date | null }>(
      `SELECT handled_by_member_id, teacher_member_id, returned_at FROM physical_loans WHERE id = $1`,
      [res.body.prestamo_id],
    );
    expect(l.rows[0]).toEqual({ handled_by_member_id: await b2b.encargadoDe(e.institucionId), teacher_member_id: e.docente.miembroId, returned_at: null });
    const audit = await ctx.pg.query<{ module: string }>(`SELECT module FROM audit_log WHERE action = 'physical_loan_created' AND entity_id = $1`, [res.body.prestamo_id]);
    expect(audit.rows).toEqual([{ module: 'b2b' }]);
    expect((await ctx.pg.query(`SELECT 1 FROM notifications WHERE recipient_user_id = $1 AND type = 'prestamo_registrado'`, [e.docente.id])).rows).toHaveLength(1);
    expect((await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'prestamo_registrado' AND recipient = $1`, [e.docente.email])).rows).toHaveLength(1);

    const abiertos = await ctx.request.get(`/api/v1/instituciones/${e.institucionId}/ludoteca/prestamos`).set(bearer(e.encargado.token));
    expect(abiertos.body.prestamos).toEqual([expect.objectContaining({ id: res.body.prestamo_id, curso: '4.º A Primaria', docente_miembro_id: e.docente.miembroId })]);
    const cat = await ctx.request.get(`/api/v1/instituciones/${e.institucionId}/ludoteca/catalogo`).set(bearer(e.docente.token));
    expect(cat.body.juegos[0]).toMatchObject({ disponibles: 1, prestados: 1 });
  });

  it('A2: un ejemplar incompleto pide confirmación mostrando la última nota', async () => {
    const e = await escuela();
    await ctx.pg.query(`UPDATE physical_copies SET condition_status = 'incomplete' WHERE id = $1`, [e.ejemplares[0]]);
    const aviso = await prestar(e, {});
    expect(aviso.status).toBe(409);
    expect(aviso.body.type).toBe('urn:acalud:problema:ejemplar-incompleto');
    expect(await copia(e.ejemplares[0]!)).toBe('assigned_to_school');
    expect((await prestar(e, { confirmar_incompleto: true })).status).toBe(201);
  });

  it('A3 / RN-23.1: dos préstamos simultáneos del mismo ejemplar → uno solo; el otro recibe el mensaje del CU', async () => {
    const e = await escuela();
    const [r1, r2] = await Promise.all([prestar(e, {}), prestar(e, {})]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const perdedor = r1.status === 409 ? r1 : r2;
    expect(perdedor.body.detail).toBe('El ejemplar seleccionado ya no se encuentra disponible en estantería. Elegí otra copia disponible.');
    expect((await ctx.pg.query(`SELECT 1 FROM physical_loans WHERE physical_copy_id = $1`, [e.ejemplares[0]])).rows).toHaveLength(1);
  });

  it('A3: un ejemplar dañado o de otra escuela no se presta', async () => {
    const e = await escuela();
    await ctx.pg.query(`UPDATE physical_copies SET condition_status = 'damaged' WHERE id = $1`, [e.ejemplares[0]]);
    expect((await prestar(e, {})).body.type).toBe('urn:acalud:problema:ejemplar-no-disponible');
    const otra = await escuela();
    expect((await prestar(e, { ejemplar_id: otra.ejemplares[1] })).status).toBe(409);
  });

  it('A4: docente invitado o revocado → 422 con el mensaje del CU; A6: curso vacío o largo → 422', async () => {
    const e = await escuela();
    const invitado = await b2b.miembro(e.institucionId, 'invited');
    const res = await prestar(e, { docente_miembro_id: invitado.miembroId });
    expect(res.status).toBe(422);
    expect(res.body.detail).toBe('El docente seleccionado no posee acceso activo en la institución. Verificá su estado en el Plantel Docente.');
    expect((await prestar(e, { curso: '   ' })).status).toBe(422);
    expect((await prestar(e, { curso: 'x'.repeat(81) })).status).toBe(422);
  });

  it('A1: un docente no presta (403); en mora no se presta (409 con el estado)', async () => {
    const e = await escuela();
    const res = await prestar(e, {}, e.docente.token);
    expect(res.status).toBe(403);
    expect(res.body.detail).toBe('Solo el Encargado de Ludoteca puede registrar salidas físicas.');
    await ctx.pg.query(`UPDATE subscriptions SET status = 'past_due' WHERE id = $1`, [e.suscripcionId]);
    const mora = await prestar(e, {});
    expect(mora.status).toBe(409);
    expect(mora.body.detail).toBe('No se pueden registrar préstamos: la suscripción está en mora.');
  });
});
