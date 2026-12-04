import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { sembrarSesionLegada } from './helpers/sesion-legada';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-029 · Cargar sesión de uso y CU-030 · Ver mis sesiones cargadas
const PW = 'correcta-bateria-caballo-grapa';

let ctx: CtxApp;

beforeAll(async () => {
  ctx = await levantarApp();
});

afterAll(async () => {
  await ctx?.detener();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function docente(nombre = 'Ana Gómez'): Promise<{ token: string; email: string; id: string }> {
  const email = `${randomUUID()}@escuela.edu.ar`;
  const [nombrePila, apellido] = nombre.split(' ');
  await ctx.request
    .post('/api/v1/auth/registro')
    .send({ email, contrasena: PW, nombre: nombrePila, apellido });
  await ctx.pg.query(`UPDATE users SET email_verified = true WHERE email = $1`, [email]);
  const login = await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW });
  const r = await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email]);
  return { token: login.body.token as string, email, id: r.rows[0]!.id };
}

async function institucionDe(token: string): Promise<string> {
  const res = await ctx.request
    .post('/api/v1/instituciones')
    .set(bearer(token))
    .send(cuerpoInstitucion());
  expect(res.status).toBe(201);
  return res.body.institucion_id as string;
}

async function producto(nombre: string): Promise<string> {
  const r = await ctx.pg.query<{ id: string }>(
    `INSERT INTO products (name, price, weight_grams, stock, is_active)
     VALUES ($1, 1000, 500, 100, true) RETURNING id`,
    [nombre],
  );
  return r.rows[0]!.id;
}

async function inventario(
  institucionId: string,
  productoId: string,
  adquirida: number,
  asignada = 0,
): Promise<void> {
  await ctx.pg.query(
    `INSERT INTO institutional_inventories (institution_id, product_id, quantity_purchased, quantity_assigned)
     VALUES ($1, $2, $3, $4)`,
    [institucionId, productoId, adquirida, asignada],
  );
}

/** Vincula un docente nuevo (no admin) y activo a la institución. */
async function docenteVinculado(
  institucionId: string,
  nombre = 'Laura Profesora',
): Promise<{ token: string; email: string; id: string; teacherId: string }> {
  const d = await docente(nombre);
  const r = await ctx.pg.query<{ id: string }>(
    `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at)
     VALUES ($1, $2, $3, 'docente', 'active', now()) RETURNING id`,
    [institucionId, d.id, d.email],
  );
  return { ...d, teacherId: r.rows[0]!.id };
}

async function asignarLicencia(
  institucionId: string,
  productoId: string,
  teacherId: string,
  encargadoTeacherId: string,
): Promise<void> {
  await ctx.pg.query(
    `INSERT INTO institutional_assignments (institution_id, product_id, institutional_teacher_id, quantity_assigned, status, assigned_by)
     VALUES ($1, $2, $3, 1, 'active', $4)`,
    [institucionId, productoId, teacherId, encargadoTeacherId],
  );
}

// CU-26: la carga v1 se retiró; se siembra por SQL (helpers/sesion-legada.ts) hasta reescribir CU-27/28/29.
const cargarSesion = (token: string, body: Parameters<typeof sembrarSesionLegada>[2]) => sembrarSesionLegada(ctx, token, body);


const misAsignaciones = (token: string) =>
  ctx.request.get('/api/v1/docentes/me/asignaciones').set(bearer(token));


// CU-029/CU-030 v1 (carga e historial de sesiones) se retiraron: los cubren CU-26/27 v2
// en sesiones-aulicas.integration.spec.ts.

describe('CU-029 paso 2 / CU-030 · GET /docentes/me/asignaciones', () => {
  it('INS-CU029-ASIG-001: lista los juegos asignados al docente con su conteo de sesiones', async () => {
    const encargado = await docente('Directora Marta');
    const institucionId = await institucionDe(encargado.token);
    const rEncargado = await ctx.pg.query<{ id: string }>(
      `SELECT id FROM institution_members WHERE user_id = $1`,
      [encargado.id],
    );
    const encargadoTeacherId = rEncargado.rows[0]!.id;

    const productoId = await producto('Juego Ajedrez');
    await inventario(institucionId, productoId, 5, 1);
    const profe = await docenteVinculado(institucionId, 'Pedro Profe');
    await asignarLicencia(institucionId, productoId, profe.teacherId, encargadoTeacherId);

    // Sin sesiones cargadas todavía.
    const antes = await misAsignaciones(profe.token);
    expect(antes.status).toBe(200);
    expect(antes.body.juegos).toHaveLength(1);
    expect(antes.body.juegos[0].producto_id).toBe(productoId);
    expect(antes.body.juegos[0].cantidad).toBe(1);
    expect(antes.body.juegos[0].total_sesiones).toBe(0);
    expect(antes.body.juegos[0].ultima_sesion_en).toBeNull();

    // Tras cargar una sesión, el conteo se refleja.
    await cargarSesion(profe.token, {
      producto_id: productoId,
      fecha_uso: new Date().toISOString(),
      grupo: '3°A',
      cantidad_estudiantes: 20,
      duracion_minutos: 30,
      satisfaccion_docente: 4,
      aprendizajes_clave: 'Estrategias básicas de apertura en ajedrez escolar.',
      reutilizaria: true,
    });

    const despues = await misAsignaciones(profe.token);
    expect(despues.body.juegos[0].total_sesiones).toBe(1);
    expect(despues.body.juegos[0].ultima_sesion_en).not.toBeNull();
  });

  it('INS-CU029-ASIG-002: docente sin vinculación institucional recibe lista vacía (no error)', async () => {
    const suelto = await docente('Docente Suelto');
    const res = await misAsignaciones(suelto.token);
    expect(res.status).toBe(200);
    expect(res.body.juegos).toEqual([]);
  });

  it('INS-CU029-ASIG-003: sin sesión → 401', async () => {
    const res = await ctx.request.get('/api/v1/docentes/me/asignaciones');
    expect(res.status).toBe(401);
  });
});
