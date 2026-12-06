import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-30 (v2) A4 · Paquetes Base de Ludoteca B2B, contra la app real + PostgreSQL real.
const PW = 'Correcta-bateria-caballo-grapa9';

let ctx: CtxApp;
let admin: string;
let docente: string;
let nivel: Record<string, string>;

async function token(esAdmin: boolean): Promise<string> {
  const email = `${randomUUID()}@acalud.test`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Ana Admin', acepta_terminos: true });
  await ctx.pg.query(`UPDATE users SET email_verified = true${esAdmin ? ", role = 'admin'" : ''} WHERE email = $1`, [email]);
  return (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
}

async function juego(nombre: string, activo = true): Promise<string> {
  const r = await ctx.pg.query<{ id: string }>(
    `INSERT INTO products (name, price, weight_grams, stock, is_active) VALUES ($1, 1000, 500, 0, $2) RETURNING id`,
    [nombre, activo],
  );
  return r.rows[0]!.id;
}

beforeAll(async () => {
  ctx = await levantarApp();
  admin = await token(true);
  docente = await token(false);
  const niveles = await ctx.pg.query<{ id: string; name: string }>(`SELECT id, name FROM levels`);
  nivel = Object.fromEntries(niveles.rows.map((n) => [n.name, n.id]));
});

afterAll(async () => {
  await ctx?.detener();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function cuerpo(extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  return {
    nombre: `Ludoteca Primaria ${randomUUID().slice(0, 6)}`,
    descripcion: 'Paquete orientativo para primer ciclo.',
    nivel_id: nivel['Primaria'],
    precio_mensual: 45000,
    precio_anual: 480000,
    jornadas_incluidas: 2,
    items: [
      { producto_id: await juego('Fracciones'), cantidad: 3 },
      { producto_id: await juego('Geometría'), cantidad: 2 },
    ],
    ...extra,
  };
}

const crear = (body: Record<string, unknown>, t = admin) => ctx.request.post('/api/v1/admin/paquetes').set(bearer(t)).send(body);

describe('CU-30 A4 · paquetes base B2B', () => {
  it('solo el Administrador', async () => {
    expect((await ctx.request.get('/api/v1/admin/paquetes')).status).toBe(401);
    expect((await crear(await cuerpo(), docente)).status).toBe(403);
  });

  it('alta con composición, tarifas orientativas y jornadas; auditoría package_created', async () => {
    const res = await crear(await cuerpo());
    expect(res.status).toBe(201);
    expect(res.body.paquete).toMatchObject({
      nivel_nombre: 'Primaria',
      precio_mensual: 45000,
      precio_anual: 480000,
      jornadas_incluidas: 2,
      activo: true,
    });
    expect(res.body.paquete.items.map((i: { producto_nombre: string; cantidad: number }) => [i.producto_nombre, i.cantidad])).toEqual([
      ['Fracciones', 3],
      ['Geometría', 2],
    ]);
    const evento = await ctx.pg.query<{ module: string }>(
      `SELECT module FROM audit_log WHERE action = 'package_created' AND entity_id = $1`,
      [res.body.paquete.id],
    );
    expect(evento.rows).toEqual([{ module: 'backoffice' }]);
  });

  it('A7 / RN-08: un paquete para Superior / Adultos → 422 con el mensaje del CU', async () => {
    const res = await crear(await cuerpo({ nivel_id: nivel['Superior / Adultos'] }));
    expect(res.status).toBe(422);
    expect(res.body.detail).toBe('Los paquetes de ludoteca solo admiten niveles Inicial, Primaria o Secundaria.');
  });

  it('composición: juegos activos, sin repetir, cantidad > 0, al menos uno', async () => {
    const inactivo = await juego('Descontinuado', false);
    expect((await crear(await cuerpo({ items: [{ producto_id: inactivo, cantidad: 1 }] }))).status).toBe(422);
    expect((await crear(await cuerpo({ items: [{ producto_id: randomUUID(), cantidad: 1 }] }))).status).toBe(422);
    const j = await juego('Repetido');
    expect(
      (await crear(await cuerpo({ items: [{ producto_id: j, cantidad: 1 }, { producto_id: j, cantidad: 2 }] }))).status,
    ).toBe(422);
    expect((await crear(await cuerpo({ items: [{ producto_id: j, cantidad: 0 }] }))).status).toBe(422);
    expect((await crear(await cuerpo({ items: [] }))).status).toBe(422);
    expect((await crear(await cuerpo({ precio_mensual: -1 }))).status).toBe(422);
  });

  it('nombre único → 409; edición reemplaza la composición; baja lógica', async () => {
    const base = await cuerpo();
    const alta = await crear(base);
    expect((await crear(await cuerpo({ nombre: base['nombre'] }))).status).toBe(409);

    const id = alta.body.paquete.id as string;
    const nuevoJuego = await juego('Memotest');
    const edit = await ctx.request
      .put(`/api/v1/admin/paquetes/${id}`)
      .set(bearer(admin))
      .send({ ...base, activo: false, items: [{ producto_id: nuevoJuego, cantidad: 5 }] });
    expect(edit.status).toBe(200);
    expect(edit.body.paquete.activo).toBe(false);
    expect(edit.body.paquete.items).toEqual([{ producto_id: nuevoJuego, producto_nombre: 'Memotest', cantidad: 5 }]);
    expect((await ctx.request.put(`/api/v1/admin/paquetes/${randomUUID()}`).set(bearer(admin)).send(base)).status).toBe(404);
  });
});
