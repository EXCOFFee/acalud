import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, type Cuenta, escenariosB2B } from './helpers/b2b';

// V91 · A1 del Backoffice: el intento de una cuenta sin rol admin se audita antes del 403.
let ctx: CtxApp;
let admin: Cuenta;
let comprador: Cuenta;

const filas = (actor: string) =>
  ctx.pg.query<{ module: string; entity_type: string; entity_id: string; new_values: { metodo: string; ruta: string }; ip: string | null }>(
    `SELECT module, entity_type, entity_id, new_values, ip FROM audit_log WHERE action = 'admin_access_denied' AND actor_user_id = $1 ORDER BY created_at`,
    [actor],
  );

beforeAll(async () => {
  ctx = await levantarApp();
  const b2b = escenariosB2B(ctx);
  admin = await b2b.cuenta('admin');
  comprador = await b2b.cuenta();
});
afterAll(async () => {
  await ctx?.detener();
});

describe('V91 · A1 acceso denegado al Backoffice', () => {
  it('un comprador recibe 403 y queda una fila admin_access_denied con método y ruta sin query', async () => {
    const res = await ctx.request.get('/api/v1/admin/metricas').query({ desde: '2026-01-01' }).set(bearer(comprador.token));
    expect(res.status).toBe(403);
    const f = await filas(comprador.id);
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0]).toMatchObject({ module: 'backoffice', entity_type: 'users', entity_id: comprador.id, new_values: { metodo: 'GET', ruta: '/api/v1/admin/metricas' } });
    expect(f.rows[0]?.ip).toBeTruthy();
  });

  it('cada intento suma una fila (incluye métodos que escriben)', async () => {
    expect((await ctx.request.post('/api/v1/admin/ordenes/00000000-0000-0000-0000-000000000000/cancelacion').set(bearer(comprador.token))).status).toBe(403);
    const f = await filas(comprador.id);
    expect(f.rows.length).toBeGreaterThanOrEqual(2);
    expect(f.rows.at(-1)?.new_values.metodo).toBe('POST');
  });

  it('un admin pasa sin dejar fila, y sin sesión es 401 sin auditar', async () => {
    expect((await ctx.request.get('/api/v1/admin/metricas').set(bearer(admin.token))).status).toBe(200);
    expect((await filas(admin.id)).rows).toHaveLength(0);
    const antes = (await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'admin_access_denied'`)).rowCount;
    expect((await ctx.request.get('/api/v1/admin/metricas')).status).toBe(401);
    expect((await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'admin_access_denied'`)).rowCount).toBe(antes);
  });
});
