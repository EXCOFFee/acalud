import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-30 (v2) A3 · Taxonomía Pedagógica, contra la app real + PostgreSQL real.
const PW = 'Correcta-bateria-caballo-grapa9';

let ctx: CtxApp;
let admin: string;
let docente: string;

async function token(esAdmin: boolean): Promise<string> {
  const email = `${randomUUID()}@acalud.test`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Ana Admin', acepta_terminos: true });
  await ctx.pg.query(`UPDATE users SET email_verified = true${esAdmin ? ", role = 'admin'" : ''} WHERE email = $1`, [email]);
  return (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
}

beforeAll(async () => {
  ctx = await levantarApp();
  admin = await token(true);
  docente = await token(false);
});

afterAll(async () => {
  await ctx?.detener();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const nombre = (base: string) => `${base} ${randomUUID().slice(0, 6)}`;

describe('CU-30 A3 · Taxonomía pedagógica', () => {
  it('solo el Administrador; niveles en solo lectura con su indicador B2B (RN-08)', async () => {
    expect((await ctx.request.get('/api/v1/admin/taxonomia').set(bearer(docente))).status).toBe(403);
    const res = await ctx.request.get('/api/v1/admin/taxonomia').set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.niveles.map((n: { nombre: string; habilitado_b2b: boolean }) => [n.nombre, n.habilitado_b2b])).toEqual([
      ['Inicial', true],
      ['Primaria', true],
      ['Secundaria', true],
      ['Superior / Adultos', false],
    ]);
    // No hay ruta para editar niveles: el indicador está protegido.
    expect((await ctx.request.post('/api/v1/admin/taxonomia/niveles').set(bearer(admin)).send({ nombre: 'X' })).status).toBe(404);
  });

  it('alta y renombrado de habilidad blanda (con descripción) y de materia; nombre único', async () => {
    const hab = await ctx.request
      .post('/api/v1/admin/taxonomia/habilidades')
      .set(bearer(admin))
      .send({ nombre: nombre('Trabajo en equipo'), descripcion: 'Colaborar para un objetivo común' });
    expect(hab.status).toBe(201);
    expect(hab.body.termino.descripcion).toBe('Colaborar para un objetivo común');

    const nombreMateria = nombre('Educación Ambiental');
    const mat = await ctx.request.post('/api/v1/admin/taxonomia/materias').set(bearer(admin)).send({ nombre: nombreMateria });
    expect(mat.status).toBe(201);
    expect(mat.body.termino).not.toHaveProperty('descripcion');
    const dup = await ctx.request.post('/api/v1/admin/taxonomia/materias').set(bearer(admin)).send({ nombre: nombreMateria });
    expect(dup.status).toBe(409);

    const renombrada = await ctx.request
      .put(`/api/v1/admin/taxonomia/materias/${mat.body.termino.id}`)
      .set(bearer(admin))
      .send({ nombre: `${nombreMateria} II` });
    expect(renombrada.status).toBe(200);
    const evento = await ctx.pg.query<{ module: string }>(
      `SELECT module FROM audit_log WHERE action = 'subject_updated' AND entity_id = $1`,
      [mat.body.termino.id],
    );
    expect(evento.rows).toEqual([{ module: 'backoffice' }]);
  });

  it('no se borra si un juego la usa (informa cuál); sin uso, se borra', async () => {
    const hab = await ctx.request.post('/api/v1/admin/taxonomia/habilidades').set(bearer(admin)).send({ nombre: nombre('Empatía') });
    const habId = hab.body.termino.id as string;
    const juego = await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, price, weight_grams, stock, is_active) VALUES ('Dados Emocionales', 1, 500, 0, true) RETURNING id`,
    );
    await ctx.pg.query(`INSERT INTO product_soft_skills (product_id, soft_skill_id) VALUES ($1, $2)`, [juego.rows[0]!.id, habId]);

    const enUso = await ctx.request.delete(`/api/v1/admin/taxonomia/habilidades/${habId}`).set(bearer(admin));
    expect(enUso.status).toBe(409);
    expect(enUso.body.detail).toContain('Dados Emocionales');

    await ctx.pg.query(`DELETE FROM product_soft_skills WHERE soft_skill_id = $1`, [habId]);
    expect((await ctx.request.delete(`/api/v1/admin/taxonomia/habilidades/${habId}`).set(bearer(admin))).status).toBe(204);
  });

  it('una materia elegida en un perfil docente tampoco se borra', async () => {
    const mat = await ctx.request.post('/api/v1/admin/taxonomia/materias').set(bearer(admin)).send({ nombre: nombre('Robótica') });
    const matId = mat.body.termino.id as string;
    const u = await ctx.pg.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name) VALUES (gen_random_uuid() || '@x.com', 'h', 'Docente') RETURNING id`,
    );
    await ctx.pg.query(`INSERT INTO teacher_profiles (user_id) VALUES ($1)`, [u.rows[0]!.id]);
    await ctx.pg.query(`INSERT INTO teacher_profile_subjects (teacher_user_id, subject_id) VALUES ($1, $2)`, [u.rows[0]!.id, matId]);
    const res = await ctx.request.delete(`/api/v1/admin/taxonomia/materias/${matId}`).set(bearer(admin));
    expect(res.status).toBe(409);
    expect(res.body.detail).toContain('1 perfil(es) docente(s)');
  });

  it('tipo inexistente o id inválido → 404', async () => {
    expect((await ctx.request.post('/api/v1/admin/taxonomia/colores').set(bearer(admin)).send({ nombre: 'Rojo' })).status).toBe(404);
    expect((await ctx.request.delete(`/api/v1/admin/taxonomia/materias/no-uuid`).set(bearer(admin))).status).toBe(404);
    expect((await ctx.request.delete(`/api/v1/admin/taxonomia/materias/${randomUUID()}`).set(bearer(admin))).status).toBe(404);
  });
});
