import { hash } from '@node-rs/argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { esCuitValido } from '../../src/modules/institucional/domain/cuit';
import { type CtxApp, levantarApp } from './helpers/app';

// V120 · Datos de demostración: se cargan con los CHECK y triggers reales, la API los sirve y la limpieza
// deja la base como estaba (sin tocar lo que no es demo).
let ctx: CtxApp;
// El seed es un script ESM (.mjs) y los tests compilan como CommonJS: se carga con import dinámico.
let demo: typeof import('../../scripts/demo/datos-demo.mjs', { with: { 'resolution-mode': 'import' } });
const CONTRASENA = 'Demo-integracion-9fa1';

const TABLAS = ['users', 'institutions', 'products', 'editorial_partners', 'orders', 'reviews', 'b2b_quotes', 'subscriptions', 'physical_copies', 'physical_loans', 'game_sessions', 'carts', 'ludoteca_packages'];
async function conteos(): Promise<Record<string, number>> {
  const r = await ctx.pg.query<Record<string, number>>(`SELECT ${TABLAS.map((t) => `(SELECT count(*)::int FROM ${t}) AS ${t}`).join(', ')}`);
  return r.rows[0]!;
}
async function enTransaccion<T>(fn: () => Promise<T>): Promise<T> {
  await ctx.pg.query('BEGIN');
  try {
    const r = await fn();
    await ctx.pg.query('COMMIT');
    return r;
  } catch (e) {
    await ctx.pg.query('ROLLBACK');
    throw e;
  }
}

beforeAll(async () => {
  demo = await import('../../scripts/demo/datos-demo.mjs');
  ctx = await levantarApp();
});

afterAll(async () => {
  await ctx?.detener();
});

describe('V120 · datos de demostración', () => {
  it('los CUIT generados pasan la validación de ARCA (CU-16 A3)', () => {
    for (const cuerpo of [71234560, 71555120, 71888300, 71999010]) expect(esCuitValido(demo.cuit('30', cuerpo))).toBe(true);
  });

  it('carga, la API los sirve, una segunda carga se detecta, y la limpieza deja la base como estaba', async () => {
    // Un dato que no es demo, para comprobar que la limpieza no lo toca.
    await ctx.pg.query(`INSERT INTO editorial_partners (name, slug, is_active, is_own_brand) VALUES ('Editorial real', 'editorial-real', true, false)`);
    const antes = await conteos();
    expect(await demo.hayDemo(ctx.pg)).toBe(false);

    const hashContrasena = await hash(CONTRASENA);
    const cargado = await enTransaccion(() => demo.sembrarDemo(ctx.pg, { hashContrasena }));
    expect(cargado).toMatchObject({ users: 11, institutions: 4, products: 12, orders: 8, b2b_quotes: 7, subscriptions: 3, game_sessions: 12, physical_loans: 14, reviews: 6 });
    expect(await demo.hayDemo(ctx.pg)).toBe(true);

    // Las cuentas entran con la contraseña elegida y ven sus datos.
    const login = await ctx.request.post('/api/v1/auth/sesion').send({ email: 'encargada.caba@demo.acalud.test', contrasena: CONTRASENA });
    expect(login.status).toBe(200);
    const inst = (await ctx.pg.query<{ id: string }>(`SELECT id FROM institutions WHERE email = 'escuela12.caba@demo.acalud.test'`)).rows[0]!.id;
    const ludoteca = await ctx.request.get(`/api/v1/instituciones/${inst}/ludoteca`).set('Authorization', `Bearer ${login.body.token}`);
    expect(ludoteca.status).toBe(200);
    expect(ludoteca.body.suscripcion).toMatchObject({ estado: 'active' });
    const dashboard = await ctx.request.get(`/api/v1/instituciones/${inst}/ludoteca/dashboard`).set('Authorization', `Bearer ${login.body.token}`);
    expect(dashboard.status).toBe(200);
    const admin = await ctx.request.post('/api/v1/auth/sesion').send({ email: 'admin@demo.acalud.test', contrasena: CONTRASENA });
    const bandeja = await ctx.request.get('/api/v1/admin/resenas').set('Authorization', `Bearer ${admin.body.token}`);
    expect(bandeja.body.contadores).toMatchObject({ reportadas: 1, ocultas: 1, con_aval: 1 });

    const borrado = await enTransaccion(() => demo.limpiarDemo(ctx.pg));
    expect(borrado).toMatchObject({ users: 11, institutions: 4, products: 12, products_desactivados: 0 });
    expect(await demo.hayDemo(ctx.pg)).toBe(false);
    expect(await conteos()).toEqual(antes);
    expect((await ctx.pg.query(`SELECT 1 FROM editorial_partners WHERE slug = 'editorial-real'`)).rows).toHaveLength(1);

    // Y se puede volver a cargar.
    await enTransaccion(() => demo.sembrarDemo(ctx.pg, { hashContrasena }));
    expect(await demo.hayDemo(ctx.pg)).toBe(true);
  });
});
