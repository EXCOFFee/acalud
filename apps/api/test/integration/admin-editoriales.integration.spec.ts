import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-30 (v2) A2 · ABM de Editoriales Aliadas, contra la app real + PostgreSQL real.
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

function cuerpo(extra: Record<string, unknown> = {}): Record<string, unknown> {
  const sufijo = randomUUID().slice(0, 8);
  return {
    nombre: `Editorial ${sufijo}`,
    slug: `editorial-${sufijo}`,
    descripcion: 'Editorial argentina de juegos de mesa educativos.',
    logo_url: 'https://cdn.example.com/logo.png',
    email_contacto: 'contacto@editorial.com.ar',
    margen_mayorista_pct: 35,
    ...extra,
  };
}

const crear = (body: Record<string, unknown>, t = admin) =>
  ctx.request.post('/api/v1/admin/editoriales').set(bearer(t)).send(body);
const editar = (id: string, body: Record<string, unknown>) =>
  ctx.request.put(`/api/v1/admin/editoriales/${id}`).set(bearer(admin)).send(body);

describe('CU-30 A2 · ABM de editoriales', () => {
  it('A1: solo el Administrador (401 sin sesión, 403 con otro rol)', async () => {
    expect((await ctx.request.get('/api/v1/admin/editoriales')).status).toBe(401);
    expect((await ctx.request.get('/api/v1/admin/editoriales').set(bearer(docente))).status).toBe(403);
    expect((await crear(cuerpo(), docente)).status).toBe(403);
  });

  it('alta: guarda los datos internos, marca propia y audita en backoffice', async () => {
    const res = await crear(cuerpo({ marca_propia: true }));
    expect(res.status).toBe(201);
    expect(res.body.editorial).toMatchObject({
      margen_mayorista_pct: 35,
      email_contacto: 'contacto@editorial.com.ar',
      marca_propia: true,
      activa: true,
      productos_activos: 0,
    });
    const id = res.body.editorial.id as string;
    const evento = await ctx.pg.query<{ module: string }>(
      `SELECT module FROM audit_log WHERE action = 'editorial_created' AND entity_type = 'editorial_partners' AND entity_id = $1`,
      [id],
    );
    expect(evento.rows).toEqual([{ module: 'backoffice' }]);
  });

  it('unicidad de nombre (sin importar mayúsculas) y de slug → 409', async () => {
    const base = cuerpo();
    expect((await crear(base)).status).toBe(201);
    const mismoNombre = await crear(cuerpo({ nombre: String(base['nombre']).toUpperCase() }));
    expect(mismoNombre.status).toBe(409);
    expect(mismoNombre.body.detail).toBe('Ya existe una editorial con ese nombre.');
    const mismoSlug = await crear(cuerpo({ slug: base['slug'] }));
    expect(mismoSlug.status).toBe(409);
    expect(mismoSlug.body.detail).toBe('Ya existe una editorial con ese slug web.');
  });

  it('RN-07: no existe campo de URL de compra externa; validaciones → 422', async () => {
    // Un campo desconocido no se guarda: la URL externa no está en el contrato.
    const res = await crear(cuerpo({ external_website_url: 'https://tienda-externa.com' }));
    expect(res.status).toBe(201);
    const fila = await ctx.pg.query<{ external_website_url: string | null }>(
      `SELECT external_website_url FROM editorial_partners WHERE id = $1`,
      [res.body.editorial.id],
    );
    expect(fila.rows[0]!.external_website_url).toBeNull();

    expect((await crear(cuerpo({ slug: 'Con Espacios' }))).status).toBe(422);
    expect((await crear(cuerpo({ margen_mayorista_pct: 120 }))).status).toBe(422);
    expect((await crear(cuerpo({ logo_url: 'javascript:alert(1)' }))).status).toBe(422);
    expect((await crear(cuerpo({ descripcion: '' }))).status).toBe(422);
  });

  it('edición y listado con filtro por estado y texto', async () => {
    const id = (await crear(cuerpo())).body.editorial.id as string;
    const nuevo = cuerpo({ nombre: `Renombrada ${randomUUID().slice(0, 6)}` });
    const res = await editar(id, nuevo);
    expect(res.status).toBe(200);
    expect(res.body.editorial.nombre).toBe(nuevo['nombre']);
    const evento = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'editorial_updated' AND entity_id = $1`, [id]);
    expect(evento.rows).toHaveLength(1);

    const lista = await ctx.request.get(`/api/v1/admin/editoriales?q=Renombrada`).set(bearer(admin));
    expect(lista.body.editoriales.some((e: { id: string }) => e.id === id)).toBe(true);
    expect((await editar(randomUUID(), cuerpo())).status).toBe(404);
  });

  it('A2 desactivación segura: con títulos publicados pide confirmación; confirmada, desactiva', async () => {
    const id = (await crear(cuerpo())).body.editorial.id as string;
    await ctx.pg.query(
      `INSERT INTO products (name, price, weight_grams, stock, is_active, editorial_partner_id, is_own_brand, external_url)
       VALUES ('Juego A', 1000, 500, 0, true, $1, false, 'https://x.com'), ('Juego B', 1000, 500, 0, true, $1, false, 'https://x.com')`,
      [id],
    );
    const sinConfirmar = await editar(id, cuerpo({ activa: false }));
    expect(sinConfirmar.status).toBe(409);
    expect(sinConfirmar.body.type).toBe('urn:acalud:problema:editorial-con-productos');
    expect(sinConfirmar.body.detail).toContain('2 juego(s) publicado(s)');

    const confirmado = await editar(id, cuerpo({ activa: false, confirmar_con_productos_activos: true }));
    expect(confirmado.status).toBe(200);
    expect(confirmado.body.editorial.activa).toBe(false);
  });
});
