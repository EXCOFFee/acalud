import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, escenariosB2B } from './helpers/b2b';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-28 (v2) · Ver Dashboard y Reportes del PI — Encargado.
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

const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

/**
 * Escuela activa con un juego (2 ejemplares, habilidad "Cooperación"), un docente con un préstamo,
 * un cuestionario v2 publicado (CU-25) y dos sesiones cargadas (CU-26).
 */
async function escenario() {
  const j = await b2b.juego(`Dobble ${randomUUID().slice(0, 4)}`, 2);
  const hab = (await ctx.pg.query<{ id: string }>(`INSERT INTO soft_skills (name) VALUES ($1) RETURNING id`, [`Cooperación ${randomUUID().slice(0, 6)}`])).rows[0]!.id;
  await ctx.pg.query(`INSERT INTO product_soft_skills (product_id, soft_skill_id) VALUES ($1, $2)`, [j, hab]);
  const s = await b2b.suscripcion(admin, [{ juego: j, cantidad: 2 }]);
  const ejemplares = await b2b.activar(admin, s.suscripcionId);
  const docente = await b2b.miembro(s.institucionId);
  const p = await ctx.request
    .post(`/api/v1/instituciones/${s.institucionId}/ludoteca/prestamos`)
    .set(bearer(s.encargado.token))
    .send({ ejemplar_id: ejemplares[0], docente_miembro_id: docente.miembroId, curso: '3° A' });
  const pub = await ctx.request
    .post(`/api/v1/instituciones/${s.institucionId}/cuestionario-pi/versiones`)
    .set(bearer(s.encargado.token))
    .send({
      version_base: 1,
      titulo: 'PI 2026',
      declaracion_privacidad: true,
      campos: [
        { clave: 'equipo', etiqueta: 'Trabajo en equipo', tipo: 'scale_1_5', obligatorio: true },
        { clave: 'curricular', etiqueta: '¿Vínculo curricular?', tipo: 'boolean', obligatorio: false },
        { clave: 'nota', etiqueta: 'Observación', tipo: 'short_text', obligatorio: false },
      ],
    });
  expect(pub.status).toBe(201);
  const f = (await ctx.request.get(`/api/v1/instituciones/${s.institucionId}/ludoteca/sesiones/formulario`).set(bearer(docente.token))).body;
  const campo = (et: string) => (f.plantilla.campos as { id: string; etiqueta: string }[]).find((c) => c.etiqueta === et)!.id;
  const cargar = (extra: Record<string, unknown>) =>
    ctx.request
      .post(`/api/v1/instituciones/${s.institucionId}/ludoteca/sesiones`)
      .set(bearer(docente.token))
      .send({ prestamo_id: p.body.prestamo_id, plantilla_id: f.plantilla.id, fecha: hoy(), curso: '3° A', ...extra });
  const s1 = await cargar({ alumnos: 27, duracion: 40, satisfaccion: 5, respuestas: [{ campo_id: campo('Trabajo en equipo'), valor: 4 }, { campo_id: campo('¿Vínculo curricular?'), valor: true }] });
  const s2 = await cargar({ curso: '3° B', alumnos: 20, duracion: 50, satisfaccion: 3, respuestas: [{ campo_id: campo('Trabajo en equipo'), valor: 2 }, { campo_id: campo('Observación'), valor: 'Costó arrancar' }] });
  expect([s1.status, s2.status]).toEqual([201, 201]);
  return { ...s, juego: j, ejemplares, docente, prestamoId: p.body.prestamo_id as string, plantillaId: f.plantilla.id as string, s1: s1.body.sesion_id as string, s2: s2.body.sesion_id as string };
}
type Esc = Awaited<ReturnType<typeof escenario>>;

const dashboard = (e: { institucionId: string; encargado: { token: string } }, qs = '', token = e.encargado.token) =>
  ctx.request.get(`/api/v1/instituciones/${e.institucionId}/ludoteca/dashboard${qs}`).set(bearer(token));

describe('CU-28 · dashboard del PI', () => {
  it('pasos 2–4: KPIs, gráficos, indicadores del PI y tabla sobre el ciclo lectivo en curso', async () => {
    const e = await escenario();
    const r = await dashboard(e);
    expect(r.status).toBe(200);
    const mes = Number(hoy().slice(5, 7));
    const anio = Number(hoy().slice(0, 4));
    expect(r.body.filtro).toMatchObject({ suscripcion_id: e.suscripcionId, desde: mes >= 3 ? `${anio}-03-01` : `${anio - 1}-03-01` });
    expect(r.body.periodo_finalizado).toBe(false);
    expect(r.body.kpis).toEqual({ sesiones: 2, alumnos: 47, horas: 1.5, satisfaccion_promedio: 4, docentes: 1, prestamos: 1, ejemplares: 2, rotacion: 0.5 });
    expect(r.body.graficos.evolucion.at(-1)).toEqual({ mes: hoy().slice(0, 7), sesiones: 2, prestamos: 1 });
    expect(r.body.graficos.juegos).toEqual([{ id: e.juego, titulo: expect.any(String), sesiones: 2, satisfaccion_promedio: 4 }]);
    expect(r.body.graficos.habilidades).toEqual([{ nombre: expect.stringContaining('Cooperación'), sesiones: 2 }]);
    expect(r.body.graficos.flota).toEqual({ condicion: { intact: 2, incomplete: 0, damaged: 0, retired: 0 }, prestamos_abiertos: 1, prestamos_devueltos: 0 });
    const ind = Object.fromEntries((r.body.indicadores as { clave: string }[]).map((i) => [i.clave, i]));
    expect(ind['equipo']).toMatchObject({ tipo: 'scale_1_5', versiones: [2], n: 2, promedio: 3 });
    expect(ind['curricular']).toMatchObject({ n: 1, distribucion: [{ valor: 'Sí', cantidad: 1 }, { valor: 'No', cantidad: 0 }] });
    expect(ind['nota']).toMatchObject({ n: 1, textos: [{ fecha: hoy(), texto: 'Costó arrancar' }] });
    expect(r.body.sesiones).toHaveLength(2);
    expect(r.body.sesiones[0]).toMatchObject({ docente: expect.any(String), curso: expect.any(String), alumnos: expect.any(Number) });
    expect(r.body.opciones).toMatchObject({ juegos: [{ id: e.juego }], plantillas: [{ version: 2 }, { version: 1 }] });
  });

  it('pasos 5–6: filtros recalculan todo; orden de la tabla; versión puntual del cuestionario', async () => {
    const e = await escenario();
    const porDocente = await dashboard(e, `?docente_miembro_id=${randomUUID()}`);
    expect(porDocente.body.kpis).toMatchObject({ sesiones: 0, prestamos: 0 });
    expect(porDocente.body.sesiones).toEqual([]);
    const orden = await dashboard(e, '?orden=satisfaccion&dir=asc');
    expect(orden.body.sesiones.map((x: { id: string }) => x.id)).toEqual([e.s2, e.s1]);
    const v2 = await dashboard(e, `?plantilla_id=${e.plantillaId}`);
    expect(v2.body.kpis.sesiones).toBe(2);
    expect(v2.body.indicadores).toHaveLength(3);
  });

  it('A3: fechas invertidas → 422; versión de otra escuela → 404', async () => {
    const e = await escenario();
    const r = await dashboard(e, '?desde=2026-10-10&hasta=2026-10-01');
    expect(r.status).toBe(422);
    expect(r.body.detail).toBe('La fecha inicial no puede ser posterior a la fecha final');
    const otra = await escenario();
    expect((await dashboard(e, `?plantilla_id=${otra.plantillaId}`)).status).toBe(404);
  });

  it('A1: un docente → 403 con el texto del CU', async () => {
    const e = await escenario();
    const r = await dashboard(e, '', e.docente.token);
    expect(r.status).toBe(403);
    expect(r.body.type).toBe('urn:acalud:problema:dashboard-solo-encargado');
    expect(r.body.detail).toBe('El Dashboard Institucional está reservado al Encargado de Ludoteca / Equipo Directivo. Podés consultar tu historial personal en Mis Sesiones.');
  });

  it('A2: escuela sin suscripción → KPIs en cero y sin filtro', async () => {
    const encargado = await b2b.cuenta();
    const inst = await ctx.request.post('/api/v1/instituciones').set(bearer(encargado.token)).send(cuerpoInstitucion());
    const r = await dashboard({ institucionId: inst.body.institucion_id, encargado });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ filtro: null, kpis: { sesiones: 0, alumnos: 0, horas: 0, rotacion: null }, sesiones: [] });
  });

  it('A5: suscripción cerrada → disponible, con período finalizado', async () => {
    const e = await escenario();
    await ctx.request.post(`/api/v1/instituciones/${e.institucionId}/ludoteca/prestamos/${e.prestamoId}/devolucion`).set(bearer(e.encargado.token)).send({ condicion: 'damaged', notas: 'Caja rota en una esquina' });
    await ctx.pg.query(`UPDATE physical_copies SET location_status = 'warehouse', current_subscription_id = NULL WHERE current_subscription_id = $1`, [e.suscripcionId]);
    await ctx.pg.query(`UPDATE subscriptions SET status = 'closed' WHERE id = $1`, [e.suscripcionId]);
    const r = await dashboard(e);
    expect(r.status).toBe(200);
    expect(r.body.periodo_finalizado).toBe(true);
    expect(r.body.kpis).toMatchObject({ sesiones: 2, prestamos: 1 });
    expect(r.body.graficos.flota.prestamos_devueltos).toBe(1);
  });

  it('RN-28.1: suscripción o sesión de otra escuela → 404; sesión propia de la escuela → respuestas completas', async () => {
    const e = await escenario();
    const otra = await escenario();
    expect((await dashboard(e, `?suscripcion_id=${otra.suscripcionId}`)).status).toBe(404);
    const ver = (x: Esc, id: string) => ctx.request.get(`/api/v1/instituciones/${x.institucionId}/ludoteca/dashboard/sesiones/${id}`).set(bearer(x.encargado.token));
    expect((await ver(e, otra.s1)).status).toBe(404);
    const d = await ver(e, e.s1);
    expect(d.status).toBe(200);
    expect(d.body).toMatchObject({ alumnos: 27, plantilla: { titulo: 'PI 2026', version: 2 } });
    expect(d.body.respuestas[0]).toMatchObject({ etiqueta: 'Trabajo en equipo', valor: 4 });
  });
});
