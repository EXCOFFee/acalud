import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, escenariosB2B } from './helpers/b2b';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-25 (v2) · Parametrizar Cuestionario de Seguimiento del PI — Encargado.
let ctx: CtxApp;
let b2b: ReturnType<typeof escenariosB2B>;

beforeAll(async () => {
  ctx = await levantarApp();
  b2b = escenariosB2B(ctx);
});

afterAll(async () => {
  await ctx?.detener();
});

/** Escuela recién registrada (CU-16): nace con la v1 automática sin campos (V9). */
async function escuela() {
  const encargado = await b2b.cuenta();
  const r = await ctx.request.post('/api/v1/instituciones').set(bearer(encargado.token)).send(cuerpoInstitucion());
  return { institucionId: r.body.institucion_id as string, encargado };
}
type Escuela = Awaited<ReturnType<typeof escuela>>;

const ver = (e: Escuela, token = e.encargado.token) => ctx.request.get(`/api/v1/instituciones/${e.institucionId}/cuestionario-pi`).set(bearer(token));
const publicar = (e: Escuela, body: Record<string, unknown>, token = e.encargado.token) =>
  ctx.request
    .post(`/api/v1/instituciones/${e.institucionId}/cuestionario-pi/versiones`)
    .set(bearer(token))
    .send({ version_base: 1, titulo: 'Seguimiento 2027', declaracion_privacidad: true, ...body });
const CAMPOS = [
  { clave: 'trabajo_equipo', etiqueta: '¿Cómo fue el trabajo en equipo?', tipo: 'scale_1_5', obligatorio: true },
  { clave: 'clima_aula', etiqueta: 'Clima del aula', tipo: 'single_choice', opciones: ['Tranquilo', 'Disperso'], obligatorio: false },
];

describe('CU-25 · cuestionario del PI', () => {
  it('pasos 1–4 / A2: v1 automática sin campos y las tres plantillas sugeridas', async () => {
    const e = await escuela();
    const res = await ver(e);
    expect(res.status).toBe(200);
    expect(res.body.activa).toMatchObject({ version: 1, titulo: 'Seguimiento Estándar Acalud', activa: true, campos: [], sesiones: 0 });
    expect(res.body.sugeridas.map((s: { nivel: string }) => s.nivel)).toEqual(['Inicial', 'Primaria', 'Secundaria']);
  });

  it('pasos 8–11: publica v2, desactiva la v1 (conservada), guarda campos en orden y audita; ya no ofrece sugeridas', async () => {
    const e = await escuela();
    const res = await publicar(e, { campos: CAMPOS });
    expect(res.status).toBe(201);
    expect(res.body.version).toBe(2);
    const v = await ver(e);
    expect(v.body.activa).toMatchObject({ version: 2, titulo: 'Seguimiento 2027', cantidad_campos: 2 });
    expect(v.body.activa.campos).toEqual([
      { clave: 'trabajo_equipo', etiqueta: '¿Cómo fue el trabajo en equipo?', tipo: 'scale_1_5', opciones: null, obligatorio: true },
      { clave: 'clima_aula', etiqueta: 'Clima del aula', tipo: 'single_choice', opciones: ['Tranquilo', 'Disperso'], obligatorio: false },
    ]);
    expect(v.body.versiones.map((x: { version: number; activa: boolean }) => [x.version, x.activa])).toEqual([
      [2, true],
      [1, false],
    ]);
    expect(v.body.sugeridas).toEqual([]);
    const aud = await ctx.pg.query<{ new_values: { version: number; agregados: string[] } }>(
      `SELECT new_values FROM audit_log WHERE action = 'pi_form_template_published' AND entity_id = $1 AND module = 'b2b' AND entity_type = 'pi_form_templates'`,
      [res.body.plantilla_id],
    );
    expect(aud.rows[0]!.new_values).toMatchObject({ version: 2, agregados: ['trabajo_equipo', 'clima_aula'] });
    // A6: la versión anterior sigue legible, sin cambios.
    const v1 = await ctx.request.get(`/api/v1/instituciones/${e.institucionId}/cuestionario-pi/versiones/${v.body.versiones[1].id}`).set(bearer(e.encargado.token));
    expect(v1.body).toMatchObject({ version: 1, activa: false, campos: [] });
  });

  it('A4: término prohibido → 422 con el mensaje del CU y el campo marcado; no publica', async () => {
    const e = await escuela();
    const res = await publicar(e, { campos: [...CAMPOS, { clave: 'dni', etiqueta: 'DNI del alumno', tipo: 'short_text', obligatorio: false }] });
    expect(res.status).toBe(422);
    expect(res.body.type).toBe('urn:acalud:problema:campo-pi-prohibido');
    expect(res.body.detail).toBe(
      'Por normativa educativa (Decreto 2299/11) y Ley 25.326 no está permitido recabar datos personales ni diagnósticos clínicos de estudiantes. Reformulá la pregunta a nivel grupal/curso.',
    );
    expect(res.body.errores.map((x: { campo: number }) => x.campo)).toEqual([2]);
    expect((await ver(e)).body.activa.version).toBe(1);
  });

  it('A5: clave repetida, opciones insuficientes y sin declaración → 422 con cada error', async () => {
    const e = await escuela();
    const res = await publicar(e, {
      declaracion_privacidad: false,
      campos: [CAMPOS[0], { ...CAMPOS[0], etiqueta: 'Otra' }, { clave: 'x', etiqueta: 'Elegí', tipo: 'multi_choice', opciones: ['Una'], obligatorio: false }],
    });
    expect(res.status).toBe(422);
    expect(res.body.type).toBe('urn:acalud:problema:plantilla-pi-invalida');
    expect(res.body.errores.map((x: { campo: number | null }) => x.campo)).toEqual([1, 2, null]);
  });

  it('A3: cero campos solo con la confirmación del núcleo fijo', async () => {
    const e = await escuela();
    expect((await publicar(e, { campos: [] })).status).toBe(422);
    const ok = await publicar(e, { campos: [], solo_nucleo: true });
    expect(ok.status).toBe(201);
    expect((await ver(e)).body.activa).toMatchObject({ version: 2, campos: [] });
  });

  it('A7: publicación concurrente sobre la misma base → una gana, la otra 409; queda una sola activa', async () => {
    const e = await escuela();
    const [r1, r2] = await Promise.all([publicar(e, { campos: CAMPOS }), publicar(e, { campos: CAMPOS })]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const perdedor = r1.status === 409 ? r1 : r2;
    expect(perdedor.body.detail).toContain('v2');
    const activas = await ctx.pg.query(`SELECT 1 FROM pi_form_templates WHERE institution_id = $1 AND is_active`, [e.institucionId]);
    expect(activas.rows).toHaveLength(1);
  });

  it('primera configuración: una escuela sin ninguna versión publica la v1 (version_base null)', async () => {
    const e = await escuela();
    await ctx.pg.query(`DELETE FROM pi_form_templates WHERE institution_id = $1`, [e.institucionId]);
    expect((await ver(e)).body).toMatchObject({ activa: null, versiones: [] });
    const r = await publicar(e, { version_base: null, campos: CAMPOS });
    expect(r.body.version).toBe(1);
  });

  it('A1: un docente no accede ni publica; otra escuela → 404', async () => {
    const e = await escuela();
    const docente = await b2b.miembro(e.institucionId);
    const r = await ver(e, docente.token);
    expect(r.status).toBe(403);
    expect(r.body.detail).toBe('Solo el Encargado Institucional puede parametrizar el seguimiento del PI.');
    expect((await publicar(e, { campos: CAMPOS }, docente.token)).status).toBe(403);
    const otra = await escuela();
    expect((await ver(e, otra.encargado.token)).status).toBe(404);
  });
});
