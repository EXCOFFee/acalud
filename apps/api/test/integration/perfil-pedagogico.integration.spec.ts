import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-05 (v2) · Actualizar Perfil Pedagógico, contra la app REAL + PostgreSQL real (Testcontainers).
const PW = 'Correcta-bateria-caballo-grapa9';
const MENSAJE_OK = '¡Perfil pedagógico actualizado! Ya podés filtrar el catálogo adaptado a tus niveles y materias.';

let ctx: CtxApp;

beforeAll(async () => {
  ctx = await levantarApp();
});

afterAll(async () => {
  await ctx?.detener();
});

interface Sesion {
  email: string;
  token: string;
  id: string;
}

async function nuevaSesion(): Promise<Sesion> {
  const email = `${randomUUID()}@escuela.edu.ar`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'María Pérez', acepta_terminos: true });
  const token = (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
  const id = (await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email])).rows[0]!.id;
  return { email, token, id };
}

const ver = (s: Sesion) => ctx.request.get('/api/v1/me/perfil').set('Authorization', `Bearer ${s.token}`);
const guardar = (s: Sesion, cuerpo: Record<string, unknown>) =>
  ctx.request.put('/api/v1/me/perfil').set('Authorization', `Bearer ${s.token}`).send(cuerpo);

async function ids(tabla: 'levels' | 'subjects', nombres: string[]): Promise<string[]> {
  const r = await ctx.pg.query<{ id: string }>(`SELECT id FROM ${tabla} WHERE name = ANY($1::text[]) ORDER BY name`, [nombres]);
  return r.rows.map((x) => x.id);
}

describe('CU-05 v2 · Actualizar Perfil Pedagógico', () => {
  it('A1 · sin sesión: 401', async () => {
    expect((await ctx.request.get('/api/v1/me/perfil')).status).toBe(401);
    expect((await ctx.request.put('/api/v1/me/perfil').send({ nombre_completo: 'Ana Gómez' })).status).toBe(401);
  });

  it('A2 · primera vez: formulario vacío, notify_offers en false y catálogos completos (incluye Superior / Adultos)', async () => {
    const s = await nuevaSesion();
    const r = await ver(s);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      nombre_completo: 'María Pérez',
      email: s.email,
      email_verificado: false,
      niveles: [],
      materias: [],
      notify_offers: false,
      instituciones: [],
    });
    const niveles = (r.body.catalogo.niveles as { nombre: string }[]).map((n) => n.nombre);
    expect(niveles).toEqual(expect.arrayContaining(['Inicial', 'Primaria', 'Secundaria', 'Superior / Adultos'])); // RN-05.3
    expect(r.body.catalogo.materias.length).toBeGreaterThan(0);
    const fila = await ctx.pg.query(`SELECT 1 FROM teacher_profiles WHERE user_id = $1`, [s.id]);
    expect(fila.rows).toHaveLength(0); // ver el perfil no lo crea
  });

  it('guardar: crea el perfil, sincroniza exacto niveles y materias, actualiza el nombre y audita el resumen', async () => {
    const s = await nuevaSesion();
    const [primaria, secundaria] = await ids('levels', ['Primaria', 'Secundaria']);
    const [lengua, matematica] = await ids('subjects', ['Lengua', 'Matemática']);

    const r1 = await guardar(s, { nombre_completo: '  Ana   Gómez ', niveles: [primaria, secundaria], materias: [lengua], notify_offers: true });
    expect(r1.status).toBe(200);
    expect(r1.body.mensaje).toBe(MENSAJE_OK);
    expect(r1.body.nombre_completo).toBe('Ana Gómez'); // espacios normalizados
    expect([...r1.body.niveles].sort()).toEqual([primaria, secundaria].sort());
    expect(r1.body.materias).toEqual([lengua]);
    expect(r1.body.notify_offers).toBe(true);
    expect((await ctx.pg.query(`SELECT full_name FROM users WHERE id = $1`, [s.id])).rows[0]?.full_name).toBe('Ana Gómez');

    // Segundo guardado: se desmarca un nivel, se cambia la materia y se apaga la preferencia.
    const r2 = await guardar(s, { nombre_completo: 'Ana Gómez', niveles: [primaria], materias: [matematica], notify_offers: false });
    expect(r2.status).toBe(200);
    expect(r2.body.niveles).toEqual([primaria]);
    expect(r2.body.materias).toEqual([matematica]);
    expect(r2.body.notify_offers).toBe(false);
    const puente = await ctx.pg.query(`SELECT 1 FROM teacher_profile_levels WHERE teacher_user_id = $1`, [s.id]);
    expect(puente.rows).toHaveLength(1);

    const aud = await ctx.pg.query<{ module: string; entity_type: string; actor_user_id: string; new_values: Record<string, unknown> }>(
      `SELECT module, entity_type, actor_user_id, new_values FROM audit_log WHERE action = 'teacher_profile_updated' AND entity_id = $1 ORDER BY created_at`,
      [s.id],
    );
    expect(aud.rows).toHaveLength(2);
    expect(aud.rows[1]).toMatchObject({ module: 'auth', entity_type: 'teacher_profiles', actor_user_id: s.id });
    expect(aud.rows[1]?.new_values).toMatchObject({
      nombre_modificado: false,
      niveles: { agregados: [], quitados: [secundaria] },
      materias: { agregados: [matematica], quitados: [lengua] },
      notify_offers: { de: true, a: false },
    });
  });

  it('A3 · vaciar niveles y materias es válido: se borran las filas sin error', async () => {
    const s = await nuevaSesion();
    const [primaria] = await ids('levels', ['Primaria']);
    const [lengua] = await ids('subjects', ['Lengua']);
    await guardar(s, { nombre_completo: 'María Pérez', niveles: [primaria], materias: [lengua] });
    const r = await guardar(s, { nombre_completo: 'María Pérez', niveles: [], materias: [] });
    expect(r.status).toBe(200);
    expect(r.body.niveles).toEqual([]);
    expect(r.body.materias).toEqual([]);
    expect((await ctx.pg.query(`SELECT 1 FROM teacher_profile_subjects WHERE teacher_user_id = $1`, [s.id])).rows).toHaveLength(0);
    // Sin los campos también vale (son opcionales).
    expect((await guardar(s, { nombre_completo: 'María Pérez' })).status).toBe(200);
  });

  it('A4 · nombre vacío, corto o largo: 422 en nombre_completo y nada se guarda', async () => {
    const s = await nuevaSesion();
    for (const nombre of ['', '  ', 'Al', 'x'.repeat(151)]) {
      const r = await guardar(s, { nombre_completo: nombre });
      expect(r.status).toBe(422);
      expect(r.body.errores).toEqual([{ campo: 'nombre_completo', mensaje: expect.stringContaining('3 y 150') }]);
    }
    expect((await ctx.pg.query(`SELECT full_name FROM users WHERE id = $1`, [s.id])).rows[0]?.full_name).toBe('María Pérez');
  });

  it('A4 · un nivel o materia inexistente (o un id mal formado): 422 por campo y el cambio de nombre tampoco se guarda (atómico)', async () => {
    const s = await nuevaSesion();
    const inexistente = randomUUID();
    const r1 = await guardar(s, { nombre_completo: 'Nombre Nuevo', niveles: [inexistente] });
    expect(r1.status).toBe(422);
    expect(r1.body.errores).toEqual([{ campo: 'niveles', mensaje: expect.stringContaining('ya no está disponible') }]);
    const r2 = await guardar(s, { nombre_completo: 'Nombre Nuevo', materias: [inexistente] });
    expect(r2.body.errores?.[0]?.campo).toBe('materias');
    const r3 = await guardar(s, { nombre_completo: 'Nombre Nuevo', niveles: ['no-es-un-id'] });
    expect(r3.status).toBe(422);
    expect(r3.body.errores?.[0]?.campo).toBe('niveles');
    expect((await ctx.pg.query(`SELECT full_name FROM users WHERE id = $1`, [s.id])).rows[0]?.full_name).toBe('María Pérez');
    expect((await ctx.pg.query(`SELECT 1 FROM teacher_profiles WHERE user_id = $1`, [s.id])).rows).toHaveLength(0);
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'teacher_profile_updated' AND entity_id = $1`, [s.id])).rows).toHaveLength(0);
  });

  it('RN-05.2 · el perfil nunca cambia correo, contraseña, rol ni estado, aunque el cuerpo lo intente', async () => {
    const s = await nuevaSesion();
    const antes = (await ctx.pg.query<{ email: string; password_hash: string; role: string; is_active: boolean }>(
      `SELECT email, password_hash, role::text, is_active FROM users WHERE id = $1`, [s.id])).rows[0];
    const r = await guardar(s, { nombre_completo: 'Ana Gómez', email: 'otro@x.com', password_hash: 'x', role: 'admin', is_active: false, es_admin: true });
    expect(r.status).toBe(200);
    expect(r.body.email).toBe(s.email);
    const despues = (await ctx.pg.query(`SELECT email, password_hash, role::text, is_active FROM users WHERE id = $1`, [s.id])).rows[0];
    expect(despues).toEqual(antes);
  });

  it('RNF-02 · el nombre se guarda como texto plano: sin < ni > ni caracteres de control', async () => {
    const s = await nuevaSesion();
    const r = await guardar(s, { nombre_completo: '<script>alert(1)</script>\u0007 Ana' });
    expect(r.status).toBe(200);
    expect(r.body.nombre_completo).not.toMatch(/[<>\u0000-\u001f]/);
    expect(r.body.nombre_completo).toContain('Ana');
  });

  it('bloque 3 · membresías de solo lectura: escuelas activas e invitaciones, sin las de escuelas suspendidas', async () => {
    const s = await nuevaSesion();
    const escuela = async (nombre: string, status = 'active') =>
      (await ctx.pg.query<{ id: string }>(
        `INSERT INTO institutions (legal_name, tax_id, email, status) VALUES ($1, $2, $3, $4::institution_status) RETURNING id`,
        [nombre, String(Math.floor(Math.random() * 1e11)).padStart(11, '3'), `${randomUUID()}@escuela.edu.ar`, status],
      )).rows[0]!.id;
    const norte = await escuela('Escuela Norte');
    const sur = await escuela('Colegio Sur');
    const suspendida = await escuela('Escuela Suspendida', 'suspended');
    await ctx.pg.query(`INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at) VALUES ($1, $2, $3, 'encargado', 'active', now())`, [norte, s.id, s.email]);
    await ctx.pg.query(`INSERT INTO institution_members (institution_id, user_id, invited_email, role, status) VALUES ($1, $2, $3, 'docente', 'invited')`, [sur, s.id, s.email]);
    await ctx.pg.query(`INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at) VALUES ($1, $2, $3, 'docente', 'active', now())`, [suspendida, s.id, s.email]);
    const r = await ver(s);
    expect(r.body.instituciones).toEqual([
      { id: sur, nombre: 'Colegio Sur', rol: 'docente', estado: 'invited' },
      { id: norte, nombre: 'Escuela Norte', rol: 'encargado', estado: 'active' },
    ]);
  });

  it('cada cuenta edita solo su perfil: el id sale de la sesión', async () => {
    const a = await nuevaSesion();
    const b = await nuevaSesion();
    const [primaria] = await ids('levels', ['Primaria']);
    await guardar(a, { nombre_completo: 'Cuenta A', niveles: [primaria] });
    expect((await ver(b)).body).toMatchObject({ nombre_completo: 'María Pérez', niveles: [] });
  });

  it('el perfil guardado alimenta el filtro "adaptar a mi perfil" del catálogo (CU-07)', async () => {
    const s = await nuevaSesion();
    const [primaria] = await ids('levels', ['Primaria']);
    await guardar(s, { nombre_completo: 'María Pérez', niveles: [primaria] });
    const r = await ctx.pg.query<{ level_id: string }>(`SELECT level_id FROM teacher_profile_levels WHERE teacher_user_id = $1`, [s.id]);
    expect(r.rows.map((x) => x.level_id)).toEqual([primaria]);
  });
});
