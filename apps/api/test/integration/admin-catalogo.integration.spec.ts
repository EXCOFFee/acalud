import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-30 (v2) · ABM de Juegos Físicos, contra la app real + PostgreSQL real.
const PW = 'Correcta-bateria-caballo-grapa9';

let ctx: CtxApp;
let admin: string;
let docente: string;
let editorialId: string;
let editorialPropiaId: string;
let nivel: Record<string, string>;
let habilidadId: string;
let materiaId: string;

async function token(esAdmin: boolean): Promise<string> {
  const email = `${randomUUID()}@acalud.test`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Ana Admin', acepta_terminos: true });
  await ctx.pg.query(`UPDATE users SET email_verified = true${esAdmin ? ", role = 'admin'" : ''} WHERE email = $1`, [email]);
  return (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
}

async function editorial(propia: boolean, activa = true): Promise<string> {
  const s = randomUUID().slice(0, 8);
  const r = await ctx.pg.query<{ id: string }>(
    `INSERT INTO editorial_partners (name, slug, description, is_own_brand, is_active) VALUES ($1, $2, 'Editorial', $3, $4) RETURNING id`,
    [`Editorial ${s}`, `editorial-${s}`, propia, activa],
  );
  return r.rows[0]!.id;
}

beforeAll(async () => {
  ctx = await levantarApp();
  admin = await token(true);
  docente = await token(false);
  editorialId = await editorial(false);
  editorialPropiaId = await editorial(true);
  const niveles = await ctx.pg.query<{ id: string; name: string }>(`SELECT id, name FROM levels`);
  nivel = Object.fromEntries(niveles.rows.map((n) => [n.name, n.id]));
  habilidadId = (await ctx.pg.query<{ id: string }>(`INSERT INTO soft_skills (name) VALUES ('Cooperación') RETURNING id`)).rows[0]!.id;
  materiaId = (await ctx.pg.query<{ id: string }>(`SELECT id FROM subjects LIMIT 1`)).rows[0]!.id;
});

afterAll(async () => {
  await ctx?.detener();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

function cuerpo(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    editorial_id: editorialId,
    sku: `MAT-${randomUUID().slice(0, 8)}`,
    titulo: 'Fracciones en Juego',
    descripcion: 'Juego de cartas para trabajar fracciones.',
    imagen_url: 'https://cdn.example.com/fracciones.png',
    resumen_pedagogico: 'Comparar y ordenar fracciones con apoyo visual.',
    notas_continuidad: 'Se puede jugar en casa con una sola baraja.',
    tutorial_url: 'https://video.example.com/fracciones',
    niveles: [nivel['Primaria']],
    materias: [materiaId],
    habilidades: [habilidadId],
    edad_minima: 8,
    edad_maxima: 12,
    jugadores_min: 2,
    jugadores_max: 6,
    duracion_minutos: 30,
    peso_gramos: 450,
    largo_cm: 20,
    ancho_cm: 15,
    alto_cm: 5,
    precio: 12500,
    umbral_mayorista: 5,
    descuento_mayorista_porcentaje: 10,
    ...extra,
  };
}

const crear = (body: Record<string, unknown>) => ctx.request.post('/api/v1/admin/products').set(bearer(admin)).send(body);
const editar = (id: string, body: Record<string, unknown>) =>
  ctx.request.put(`/api/v1/admin/products/${id}`).set(bearer(admin)).send(body);

describe('CU-30 · permisos (A1)', () => {
  it('sin sesión 401; con otro rol 403', async () => {
    expect((await ctx.request.get('/api/v1/admin/products')).status).toBe(401);
    expect((await ctx.request.post('/api/v1/admin/products').set(bearer(docente)).send(cuerpo())).status).toBe(403);
  });
});

describe('CU-30 · alta de juego (pasos 4–10)', () => {
  it('guarda ficha completa, etiquetas pedagógicas, nace con stock 0 y audita product_created', async () => {
    const res = await crear(cuerpo());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      titulo: 'Fracciones en Juego',
      editorial_id: editorialId,
      resumen_pedagogico: 'Comparar y ordenar fracciones con apoyo visual.',
      niveles: [nivel['Primaria']],
      materias: [materiaId],
      habilidades: [habilidadId],
      edad_minima: 8,
      jugadores_max: 6,
      peso_gramos: 450,
      umbral_mayorista: 5,
      descuento_mayorista_porcentaje: 10,
      stock: 0,
      activo: true,
    });
    const fila = await ctx.pg.query<{ external_url: string | null; is_own_brand: boolean }>(
      `SELECT external_url, is_own_brand FROM products WHERE id = $1`,
      [res.body.id],
    );
    expect(fila.rows[0]).toEqual({ external_url: null, is_own_brand: false }); // RN-07; marca según editorial
    const evento = await ctx.pg.query<{ module: string }>(
      `SELECT module FROM audit_log WHERE action = 'product_created' AND entity_type = 'products' AND entity_id = $1`,
      [res.body.id],
    );
    expect(evento.rows).toEqual([{ module: 'backoffice' }]);
  });

  it('RN-30.2: el stock no se carga desde el ABM (aunque lo manden)', async () => {
    const res = await crear(cuerpo({ stock: 50 }));
    expect(res.status).toBe(201);
    expect(res.body.stock).toBe(0);
  });

  it('la marca propia sale de la editorial; un juego puede etiquetarse Superior / Adultos (RN-08)', async () => {
    const res = await crear(cuerpo({ editorial_id: editorialPropiaId, niveles: [nivel['Superior / Adultos']] }));
    expect(res.status).toBe(201);
    const fila = await ctx.pg.query<{ is_own_brand: boolean }>(`SELECT is_own_brand FROM products WHERE id = $1`, [res.body.id]);
    expect(fila.rows[0]!.is_own_brand).toBe(true);
  });

  it('paso 7 / A6: validaciones de campos → 422', async () => {
    const casos: Record<string, unknown>[] = [
      { niveles: [] },
      { habilidades: [] },
      { resumen_pedagogico: '' },
      { edad_minima: 2 },
      { edad_minima: 10, edad_maxima: 8 },
      { jugadores_min: 4, jugadores_max: 2 },
      { duracion_minutos: 0 },
      { peso_gramos: 0 },
      { umbral_mayorista: 1 }, // RN-30.1: mínimo 2 unidades
      { umbral_mayorista: 5, descuento_mayorista_porcentaje: null },
      { descuento_mayorista_porcentaje: 0 },
      { tutorial_url: 'javascript:alert(1)' },
      { niveles: [nivel['Primaria'], nivel['Primaria']] },
    ];
    for (const extra of casos) {
      const res = await crear(cuerpo(extra));
      expect(res.status, JSON.stringify(extra)).toBe(422);
    }
  });

  it('A6: SKU duplicado → 409', async () => {
    const body = cuerpo();
    expect((await crear(body)).status).toBe(201);
    const otro = await crear(cuerpo({ sku: body['sku'] }));
    expect(otro.status).toBe(409);
    expect(otro.body.detail).toBe('Ya existe otro juego con ese SKU.');
  });

  it('paso 8: editorial inactiva/inexistente o taxonomía inexistente → 422', async () => {
    const inactiva = await editorial(false, false);
    expect((await crear(cuerpo({ editorial_id: inactiva }))).status).toBe(422);
    expect((await crear(cuerpo({ editorial_id: randomUUID() }))).status).toBe(422);
    expect((await crear(cuerpo({ niveles: [randomUUID()] }))).status).toBe(422);
    expect((await crear(cuerpo({ habilidades: [randomUUID()] }))).status).toBe(422);
  });
});

describe('CU-30 · edición (paso 4) y baja lógica (A5)', () => {
  it('reemplaza etiquetas, no toca el stock y audita antes/después', async () => {
    const id = (await crear(cuerpo())).body.id as string;
    await ctx.pg.query(`UPDATE products SET stock = 7 WHERE id = $1`, [id]); // como si lo hubiera cargado CU-31
    const res = await editar(id, cuerpo({ titulo: 'Fracciones II', niveles: [nivel['Secundaria']], materias: [] }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ titulo: 'Fracciones II', niveles: [nivel['Secundaria']], materias: [], stock: 7 });
    const evento = await ctx.pg.query<{ new_values: { antes: { titulo: string }; despues: { titulo: string } } }>(
      `SELECT new_values FROM audit_log WHERE action = 'product_updated' AND entity_id = $1`,
      [id],
    );
    expect(evento.rows[0]!.new_values.antes.titulo).toBe('Fracciones en Juego');
    expect(evento.rows[0]!.new_values.despues.titulo).toBe('Fracciones II');
  });

  it('desactivar desde el formulario también registra product_deactivated', async () => {
    const id = (await crear(cuerpo())).body.id as string;
    expect((await editar(id, cuerpo({ activo: false }))).status).toBe(200);
    const evento = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'product_deactivated' AND entity_id = $1`, [id]);
    expect(evento.rows).toHaveLength(1);
  });

  it('A5: baja lógica (nunca borra) y reactivación', async () => {
    const id = (await crear(cuerpo())).body.id as string;
    const baja = await ctx.request.delete(`/api/v1/admin/products/${id}`).set(bearer(admin));
    expect(baja.status).toBe(200);
    expect(baja.body.activo).toBe(false);
    expect((await ctx.pg.query(`SELECT 1 FROM products WHERE id = $1`, [id])).rows).toHaveLength(1);
    const alta = await ctx.request.post(`/api/v1/admin/products/${id}/reactivar`).set(bearer(admin));
    expect(alta.body.activo).toBe(true);
  });

  it('id inexistente o inválido → 404', async () => {
    expect((await editar(randomUUID(), cuerpo())).status).toBe(404);
    expect((await ctx.request.get('/api/v1/admin/products/no-uuid').set(bearer(admin))).status).toBe(404);
  });

  it('un juego v1 sin los datos nuevos se abre con esos campos vacíos para completarlos', async () => {
    const v1 = await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, price, weight_grams, stock, is_active) VALUES ('Juego viejo', 100, NULL, 3, true) RETURNING id`,
    );
    const res = await ctx.request.get(`/api/v1/admin/products/${v1.rows[0]!.id}`).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ editorial_id: null, sku: null, resumen_pedagogico: null, niveles: [], stock: 3 });
  });
});

describe('CU-30 · grilla (paso 3)', () => {
  it('busca por título o SKU y filtra por editorial, nivel y estado', async () => {
    const ed = await editorial(false);
    const sku = `FILT-${randomUUID().slice(0, 6)}`;
    const a = (await crear(cuerpo({ editorial_id: ed, sku, titulo: 'Geometría Viva', niveles: [nivel['Inicial']] }))).body.id as string;
    const b = (await crear(cuerpo({ editorial_id: ed, titulo: 'Otro', activo: false }))).body.id as string;

    const porSku = await ctx.request.get(`/api/v1/admin/products?q=${sku}`).set(bearer(admin));
    expect(porSku.body.datos.map((p: { id: string }) => p.id)).toEqual([a]);
    expect(porSku.body.datos[0]).toMatchObject({ sku, editorial_nombre: expect.any(String), stock: 0 });

    const porEditorial = await ctx.request.get(`/api/v1/admin/products?editorial_id=${ed}`).set(bearer(admin));
    expect(porEditorial.body.paginacion.total).toBe(2);
    const inactivos = await ctx.request.get(`/api/v1/admin/products?editorial_id=${ed}&estado=inactivo`).set(bearer(admin));
    expect(inactivos.body.datos.map((p: { id: string }) => p.id)).toEqual([b]);
    const porNivel = await ctx.request.get(`/api/v1/admin/products?editorial_id=${ed}&nivel_id=${nivel['Inicial']}`).set(bearer(admin));
    expect(porNivel.body.datos.map((p: { id: string }) => p.id)).toEqual([a]);
  });
});
