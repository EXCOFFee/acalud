import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { bearer, type Cuenta, escenariosB2B } from './helpers/b2b';

// CU-07 (v2) · Explorar y Filtrar Catálogo Curado, contra la app real y PostgreSQL real.
// Los juegos del escenario llevan "Zeta" en el nombre para aislarlos con la búsqueda.
let ctx: CtxApp;
let b2b: ReturnType<typeof escenariosB2B>;
const id: Record<'A' | 'B' | 'C' | 'D' | 'F' | 'E1' | 'E2' | 'pensamiento' | 'equipo', string> = {} as never;
const nivel: Record<string, string> = {};
const materia: Record<string, string> = {};
const resena: Record<'compra' | 'aval' | 'reportada' | 'oculta', string> = {} as never;
const ESCUELA = `Escuela Zeta ${randomUUID().slice(0, 4)}`;

const get = (ruta: string, query: Record<string, unknown> = {}) => ctx.request.get(`/api/v1/catalogo${ruta}`).query(query);
const ids = (body: { datos: { id: string }[] }) => body.datos.map((j) => j.id);
const zeta = (query: Record<string, unknown> = {}) => get('/juegos', { q: 'Zeta', ...query });

async function insertar(sql: string, params: unknown[]): Promise<string> {
  return (await ctx.pg.query<{ id: string }>(`${sql} RETURNING id`, params)).rows[0]!.id;
}

beforeAll(async () => {
  ctx = await levantarApp();
  b2b = escenariosB2B(ctx);
  for (const r of (await ctx.pg.query<{ id: string; name: string }>(`SELECT id, name FROM levels`)).rows) nivel[r.name] = r.id;
  for (const r of (await ctx.pg.query<{ id: string; name: string }>(`SELECT id, name FROM subjects`)).rows) materia[r.name] = r.id;

  id.E1 = await insertar(`INSERT INTO editorial_partners (name, slug, is_active, contact_email, wholesale_margin_pct) VALUES ('Editorial Zeta', 'editorial-zeta', true, 'compras@zeta.test', 40)`, []);
  id.E2 = await insertar(`INSERT INTO editorial_partners (name, slug, is_active) VALUES ('Editorial Baja', 'editorial-baja', false)`, []);
  id.pensamiento = await insertar(`INSERT INTO soft_skills (name, description) VALUES ('Pensamiento crítico', 'Analizar y justificar decisiones')`, []);
  id.equipo = await insertar(`INSERT INTO soft_skills (name) VALUES ('Trabajo en equipo')`, []);

  const producto = (v: string) =>
    insertar(
      `INSERT INTO products (name, sku, description, pedagogical_summary, continuity_plan_notes, tutorial_url, price, stock, weight_grams,
         length_cm, width_cm, height_cm, min_age, max_age, min_players, max_players, duration_minutes, editorial_partner_id,
         wholesale_threshold, wholesale_discount_percent, is_active, created_at) VALUES ${v}`,
      [],
    );
  id.A = await producto(`('Fracciones Zeta', 'ZETA-A', 'Cartas de fracciones.', 'Equivalencias y comparación', 'Retomar en la semana 3', 'https://video.test/a',
    12000, 10, 800, 20, 15, 5, 8, 12, 2, 6, 30, '${id.E1}', 5, 10, true, now() - interval '3 days')`);
  id.B = await producto(`('Palabras Zeta', 'ZETA-B', 'Armado de palabras.', 'Conciencia fonológica', NULL, NULL,
    8000, 0, 500, NULL, NULL, NULL, 6, NULL, 2, 4, 45, '${id.E1}', NULL, NULL, true, now() - interval '2 days')`);
  id.C = await producto(`('Cosmos Zeta', 'ZETA-C', 'Exploración del sistema solar.', 'Astronomía', NULL, NULL,
    20000, 3, 900, NULL, NULL, NULL, 14, 99, 1, 5, NULL, NULL, NULL, NULL, true, now() - interval '1 day')`);
  id.D = await producto(`('Oculto Zeta', 'ZETA-D', 'Dado de baja.', NULL, NULL, NULL, 5000, 4, 300, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, false, now())`);
  id.F = await producto(`('Huérfano Zeta', 'ZETA-F', 'Editorial inactiva.', NULL, NULL, NULL, 5000, 4, 300, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '${id.E2}', NULL, NULL, true, now())`);

  const etiquetar = async (tabla: string, col: string, pares: [string, string][]) => {
    for (const [p, v] of pares) await ctx.pg.query(`INSERT INTO ${tabla} (product_id, ${col}) VALUES ($1, $2)`, [p, v]);
  };
  await etiquetar('product_levels', 'level_id', [
    [id.A, nivel['Primaria']!], [id.A, nivel['Secundaria']!], [id.B, nivel['Primaria']!], [id.C, nivel['Superior / Adultos']!], [id.D, nivel['Primaria']!],
  ]);
  await etiquetar('product_subjects', 'subject_id', [[id.A, materia['Matemática']!], [id.B, materia['Lengua']!], [id.C, materia['Ciencias Naturales']!]]);
  await etiquetar('product_soft_skills', 'soft_skill_id', [[id.A, id.pensamiento], [id.B, id.equipo]]);

  // Reseñas del juego A: compra (5★), aval de escuela (3★), reportada (4★, sigue visible por V7) y oculta (1★).
  const deCompra = async (rating: number, estado: string, dias: number) => {
    const autor = await b2b.cuenta();
    const orden = await insertar(
      `INSERT INTO orders (order_number, order_type, user_id, status, shipping_method, total_amount) VALUES ($1, 'b2c', $2, 'delivered', 'home_delivery', 12000)`,
      [`ACA-Z${randomUUID().slice(0, 8)}`, autor.id],
    );
    return insertar(
      `INSERT INTO reviews (user_id, product_id, verification_source, order_id, level_applied_id, rating, comment, moderation_status, created_at)
       VALUES ($1, $2, 'b2c_order', $3, $4, $5, 'Lo usé en 4.º grado y funcionó muy bien en equipos.', $6, now() - make_interval(days => $7))`,
      [autor.id, id.A, orden, nivel['Primaria'], rating, estado, dias],
    );
  };
  resena.compra = await deCompra(5, 'published', 1);
  resena.reportada = await deCompra(4, 'flagged', 2);
  resena.oculta = await deCompra(1, 'hidden', 0);
  const admin = await b2b.cuenta('admin');
  const escuela = await b2b.suscripcion(admin.token, [{ juego: await b2b.juego(`Otro ${randomUUID().slice(0, 4)}`), cantidad: 1 }], { nombre: ESCUELA });
  const docenteEscuela = await b2b.cuenta();
  resena.aval = await insertar(
    `INSERT INTO reviews (user_id, product_id, verification_source, institution_id, level_applied_id, rating, comment, is_institutional_badge, created_at)
     VALUES ($1, $2, 'b2b_ludoteca', $3, $4, 3, 'Lo aplicamos en la ludoteca de Secundaria con buenos resultados.', true, now() - interval '10 days')`,
    [docenteEscuela.id, id.A, escuela.institucionId, nivel['Secundaria']],
  );
});

afterAll(async () => {
  await ctx?.detener();
});

describe('CU-07 · listado (pasos 2–5)', () => {
  it('solo juegos activos de editoriales activas; orden por defecto "Recomendados" (V38): con stock, mejor calificados, más nuevos', async () => {
    const r = await zeta();
    expect(r.status).toBe(200);
    expect(ids(r.body)).toEqual([id.A, id.C, id.B]);
    expect(r.body.paginacion).toEqual({ pagina: 1, tamanio: 24, total: 3 });
    expect(r.body.datos[0]).toEqual({
      id: id.A,
      nombre: 'Fracciones Zeta',
      imagen_url: null,
      editorial: { id: id.E1, nombre: 'Editorial Zeta', slug: 'editorial-zeta' },
      niveles: ['Primaria', 'Secundaria'],
      materias: ['Matemática'], // V126: la web dibuja la tapa según la materia
      habilidades: ['Pensamiento crítico'],
      edad_min: 8,
      edad_max: 12,
      jugadores_min: 2,
      jugadores_max: 6,
      duracion_minutos: 30,
      calificacion: { promedio: 4, cantidad: 3 },
      precio: 12000,
      descuento_volumen: { cantidad_minima: 5, descuento_pct: 10 },
      con_stock: true,
    });
    // RN-07.1: ni costos ni datos internos de la editorial.
    expect(JSON.stringify(r.body)).not.toMatch(/wholesale_margin|contact_email|compras@zeta/);
  });

  it('filtros pedagógicos: nivel (incluye Superior / Adultos, RN-08), materia, habilidad; varias opciones del mismo filtro se suman', async () => {
    expect(ids((await zeta({ nivel: nivel['Primaria'] })).body).sort()).toEqual([id.A, id.B].sort());
    expect(ids((await zeta({ nivel: nivel['Superior / Adultos'] })).body)).toEqual([id.C]);
    expect(ids((await zeta({ nivel: [nivel['Primaria'], nivel['Superior / Adultos']] })).body)).toHaveLength(3);
    expect(ids((await zeta({ materia: materia['Lengua'] })).body)).toEqual([id.B]);
    expect(ids((await zeta({ habilidad: id.pensamiento })).body)).toEqual([id.A]);
    expect(ids((await zeta({ nivel: nivel['Primaria'], habilidad: id.equipo })).body)).toEqual([id.B]);
  });

  it('criterios lúdicos (un extremo sin cargar queda abierto; sin duración no entra en "duración máxima") y comerciales', async () => {
    expect(ids((await zeta({ edad: 7 })).body)).toEqual([id.B]);
    expect(ids((await zeta({ edad: 20 })).body)).toEqual([id.C, id.B]);
    expect(ids((await zeta({ jugadores: 1 })).body)).toEqual([id.C]);
    expect(ids((await zeta({ duracion_max: 30 })).body)).toEqual([id.A]);
    expect(ids((await zeta({ precio_min: 9000, precio_max: 15000 })).body)).toEqual([id.A]);
    expect(ids((await zeta({ con_stock: 'true' })).body)).toEqual([id.A, id.C]);
    expect(ids((await zeta({ editorial: id.E1 })).body)).toEqual([id.A, id.B]);
  });

  it('búsqueda en título, resumen pedagógico y descripción; los comodines se buscan literales (RNF-02)', async () => {
    expect(ids((await get('/juegos', { q: 'fonológica' })).body)).toEqual([id.B]);
    expect(ids((await get('/juegos', { q: 'sistema solar' })).body)).toEqual([id.C]);
    expect((await get('/juegos', { q: '%' })).body.paginacion.total).toBe(0);
  });

  it('ordenamientos', async () => {
    expect(ids((await zeta({ orden: 'precio_asc' })).body)).toEqual([id.B, id.A, id.C]);
    expect(ids((await zeta({ orden: 'precio_desc' })).body)).toEqual([id.C, id.A, id.B]);
    expect(ids((await zeta({ orden: 'recientes' })).body)).toEqual([id.C, id.B, id.A]);
    expect(ids((await zeta({ orden: 'calificacion' })).body)[0]).toBe(id.A);
    expect((await zeta({ orden: 'popular' })).status).toBe(422);
  });

  it('A1: sin coincidencias devuelve lista vacía; A6: precio mínimo mayor al máximo o negativos → 422', async () => {
    expect((await zeta({ nivel: nivel['Inicial'] })).body).toEqual({ datos: [], paginacion: { pagina: 1, tamanio: 24, total: 0 } });
    const r = await zeta({ precio_min: 5000, precio_max: 100 });
    expect(r.status).toBe(422);
    expect(r.body.type).toBe('urn:acalud:problema:filtro-catalogo-invalido');
    expect(r.body.errores).toEqual([{ campo: 'precio_min', mensaje: 'El precio mínimo no puede ser mayor que el precio máximo.' }]);
    expect((await zeta({ edad: -1 })).status).toBe(422);
    expect((await zeta({ precio_min: -10 })).status).toBe(422);
  });
});

describe('CU-07 · ficha (paso 7, A3, A4)', () => {
  it('bloques comercial, pedagógico, técnico y de comunidad; sin demos ni recursos (RN-07.3)', async () => {
    const r = await get(`/juegos/${id.A}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      sku: 'ZETA-A',
      editorial: { id: id.E1, nombre: 'Editorial Zeta', slug: 'editorial-zeta', logo_url: null, propia: false },
      precio: 12000,
      descuento_volumen: { cantidad_minima: 5, descuento_pct: 10 },
      stock: 10,
      resumen_pedagogico: 'Equivalencias y comparación',
      plan_continuidad: 'Retomar en la semana 3',
      tutorial_url: 'https://video.test/a',
      niveles: [{ id: nivel['Primaria'], nombre: 'Primaria' }, { id: nivel['Secundaria'], nombre: 'Secundaria' }],
      materias: [{ id: materia['Matemática'], nombre: 'Matemática' }],
      habilidades: [{ id: id.pensamiento, nombre: 'Pensamiento crítico', descripcion: 'Analizar y justificar decisiones' }],
      peso_gramos: 800,
      dimensiones_cm: { largo: 20, ancho: 15, alto: 5 },
      calificacion: {
        promedio: 4,
        cantidad: 3,
        distribucion: [
          { estrellas: 5, cantidad: 1 },
          { estrellas: 4, cantidad: 1 },
          { estrellas: 3, cantidad: 1 },
          { estrellas: 2, cantidad: 0 },
          { estrellas: 1, cantidad: 0 },
        ],
      },
    });
    expect(r.body.demos).toBeUndefined();
    expect(r.body.recursos).toBeUndefined();
    expect(JSON.stringify(r.body)).not.toMatch(/wholesale_margin|contact_email/);
  });

  it('A3: sin stock la ficha sigue disponible con stock 0', async () => {
    const r = await get(`/juegos/${id.B}`);
    expect(r.status).toBe(200);
    expect(r.body.stock).toBe(0);
    expect(r.body.dimensiones_cm).toBeNull();
    expect(r.body.calificacion).toMatchObject({ promedio: null, cantidad: 0 });
  });

  it('A4: dado de baja, de editorial inactiva, inexistente o mal formado → 404 con el texto del CU', async () => {
    for (const x of [id.D, id.F, randomUUID(), 'no-es-uuid']) {
      const r = await get(`/juegos/${x}`);
      expect(r.status).toBe(404);
      expect(r.body.detail).toBe('Este juego ya no se encuentra disponible en el catálogo');
    }
  });

  it('A4 / V39: similares = activos que comparten nivel o materia; si el juego no existe, los recomendados', async () => {
    const r = await get(`/juegos/${id.D}/similares`);
    expect(r.status).toBe(200);
    expect(ids(r.body)).toEqual(expect.arrayContaining([id.A, id.B]));
    expect(ids(r.body)).not.toContain(id.C);
    expect(ids(r.body)).not.toContain(id.D);
    const sinJuego = await get(`/juegos/${randomUUID()}/similares`);
    expect(sinJuego.body.datos.length).toBeGreaterThan(0);
    expect(sinJuego.body.datos.length).toBeLessThanOrEqual(4);
    expect(ids(sinJuego.body)).not.toContain(id.F);
  });
});

describe('CU-07 · filtros disponibles (paso 2) y perfil docente (A2)', () => {
  it('niveles en orden, materias, habilidades y editoriales activas; sin sesión no hay perfil', async () => {
    const r = await get('/filtros');
    expect(r.status).toBe(200);
    expect(r.body.niveles.map((n: { nombre: string }) => n.nombre)).toEqual(['Inicial', 'Primaria', 'Secundaria', 'Superior / Adultos']);
    expect(r.body.materias.length).toBeGreaterThan(5);
    expect(r.body.habilidades).toContainEqual({ id: id.pensamiento, nombre: 'Pensamiento crítico', descripcion: 'Analizar y justificar decisiones' });
    expect(r.body.editoriales).toContainEqual({ id: id.E1, nombre: 'Editorial Zeta', slug: 'editorial-zeta', propia: false });
    expect(r.body.editoriales.map((e: { id: string }) => e.id)).not.toContain(id.E2);
    expect(r.body.perfil_docente).toBeNull();
  });

  it('con sesión y perfil pedagógico cargado, devuelve sus niveles y materias', async () => {
    const docente = await b2b.cuenta();
    await ctx.pg.query(`INSERT INTO teacher_profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, [docente.id]);
    await ctx.pg.query(`INSERT INTO teacher_profile_levels (teacher_user_id, level_id) VALUES ($1, $2)`, [docente.id, nivel['Primaria']]);
    await ctx.pg.query(`INSERT INTO teacher_profile_subjects (teacher_user_id, subject_id) VALUES ($1, $2)`, [docente.id, materia['Lengua']]);
    const r = await get('/filtros').set(bearer(docente.token));
    expect(r.body.perfil_docente).toEqual({ niveles: [nivel['Primaria']], materias: [materia['Lengua']] });
    const sinPerfil = await b2b.cuenta();
    expect((await get('/filtros').set(bearer(sinPerfil.token))).body.perfil_docente).toBeNull();
  });
});

describe('CU-07 · reseñas (paso 7) y reporte (A5)', () => {
  let lector: Cuenta;
  beforeAll(async () => {
    lector = await b2b.cuenta();
  });

  const reportar = (resenaId: string, body: Record<string, unknown>, token?: string) => {
    const req = ctx.request.post(`/api/v1/resenas/${resenaId}/reportes`).send(body);
    return token === undefined ? req : req.set(bearer(token));
  };

  it('RN-07.2 + V7: publicadas y reportadas, primero el Aval Institucional y después las más recientes; nunca las ocultas', async () => {
    const r = await get(`/juegos/${id.A}/resenas`);
    expect(r.status).toBe(200);
    expect(r.body.paginacion).toEqual({ pagina: 1, tamanio: 5, total: 3 });
    expect(ids(r.body)).toEqual([resena.aval, resena.compra, resena.reportada]);
    expect(r.body.datos[0]).toMatchObject({
      autor: 'Elena Encargada',
      nivel: 'Secundaria',
      verificacion: 'uso_en_ludoteca',
      aval_institucional: ESCUELA,
      calificacion: 3,
      reportada_por_mi: false,
    });
    expect(r.body.datos[1]).toMatchObject({ verificacion: 'compra_verificada', aval_institucional: null, calificacion: 5 });
    expect((await get(`/juegos/${id.D}/resenas`)).status).toBe(404);
  });

  it('A5: reportar pasa la reseña a flagged, sigue visible, audita el motivo y admite un reporte por usuario', async () => {
    const r = await reportar(resena.compra, { motivo: 'ofensivo', detalle: 'Insulta a otra docente.' }, lector.token);
    expect(r.status).toBe(201);
    expect(r.body.mensaje).toBe('Gracias por avisarnos. Un administrador va a revisar la reseña.');
    expect((await ctx.pg.query(`SELECT moderation_status FROM reviews WHERE id = $1`, [resena.compra])).rows[0].moderation_status).toBe('flagged');
    const audit = await ctx.pg.query(`SELECT action, module, actor_user_id, old_values, new_values FROM audit_log WHERE entity_id = $1`, [resena.compra]);
    expect(audit.rows).toEqual([
      {
        action: 'review_flagged',
        module: 'b2c',
        actor_user_id: lector.id,
        old_values: { moderation_status: 'published', aval: false },
        new_values: { moderation_status: 'flagged', aval: false, motivo: 'ofensivo', detalle: 'Insulta a otra docente.' },
      },
    ]);
    const lista = await get(`/juegos/${id.A}/resenas`).set(bearer(lector.token));
    expect(lista.body.datos.find((x: { id: string }) => x.id === resena.compra)).toMatchObject({ reportada_por_mi: true });

    const otra = await reportar(resena.compra, { motivo: 'spam' }, lector.token);
    expect(otra.status).toBe(409);
    expect(otra.body.type).toBe('urn:acalud:problema:resena-ya-reportada');
  });

  it('A5: otra persona puede reportar una reseña ya reportada (queda flagged, se suma el reporte)', async () => {
    const otro = await b2b.cuenta();
    expect((await reportar(resena.reportada, { motivo: 'ofensivo' }, otro.token)).status).toBe(201);
    expect((await ctx.pg.query(`SELECT moderation_status FROM reviews WHERE id = $1`, [resena.reportada])).rows[0].moderation_status).toBe('flagged');
    expect((await ctx.pg.query(`SELECT count(*)::int AS n FROM review_reports WHERE review_id = $1`, [resena.reportada])).rows[0].n).toBe(1);
  });

  it('A5: sin sesión 401; oculta o inexistente 404; motivo fuera de la lista u "Otro" sin detalle → 422', async () => {
    expect((await reportar(resena.aval, { motivo: 'spam' })).status).toBe(401);
    expect((await reportar(resena.oculta, { motivo: 'spam' }, lector.token)).status).toBe(404);
    expect((await reportar(randomUUID(), { motivo: 'spam' }, lector.token)).status).toBe(404);
    expect((await reportar(resena.aval, { motivo: 'aburrida' }, lector.token)).status).toBe(422);
    const sinDetalle = await reportar(resena.aval, { motivo: 'otro', detalle: '   ' }, lector.token);
    expect(sinDetalle.status).toBe(422);
    expect(sinDetalle.body.errores).toEqual([{ campo: 'detalle', mensaje: 'Contanos brevemente qué problema tiene la reseña.' }]);
    expect((await ctx.pg.query(`SELECT moderation_status FROM reviews WHERE id = $1`, [resena.aval])).rows[0].moderation_status).toBe('published');
  });

  it('V118: un reporte por datos de menores la oculta al instante, revoca el aval y audita la acción automática', async () => {
    const r = await reportar(resena.aval, { motivo: 'datos_menores', detalle: 'Nombra a un alumno con su diagnóstico.' }, lector.token);
    expect(r.status).toBe(201);
    const fila = await ctx.pg.query(`SELECT moderation_status, is_institutional_badge FROM reviews WHERE id = $1`, [resena.aval]);
    expect(fila.rows[0]).toEqual({ moderation_status: 'hidden', is_institutional_badge: false });
    const audit = await ctx.pg.query(`SELECT action, module, actor_user_id, old_values, new_values FROM audit_log WHERE entity_id = $1`, [resena.aval]);
    expect(audit.rows).toEqual([
      {
        action: 'review_auto_hidden_minor_data',
        module: 'b2c',
        actor_user_id: lector.id,
        old_values: { moderation_status: 'published', aval: true },
        new_values: { moderation_status: 'hidden', aval: false, motivo: 'datos_menores', detalle: 'Nombra a un alumno con su diagnóstico.' },
      },
    ]);
    const lista = await get(`/juegos/${id.A}/resenas`);
    expect(ids(lista.body)).not.toContain(resena.aval);
    // Ya no está visible: otro reporte responde 404 como cualquier reseña oculta.
    const otro = await b2b.cuenta();
    expect((await reportar(resena.aval, { motivo: 'spam' }, otro.token)).status).toBe(404);
  });
});
