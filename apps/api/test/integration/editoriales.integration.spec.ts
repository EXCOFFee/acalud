import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// CU-08 (v2) · Explorar Editoriales Aliadas — contra la app real + PostgreSQL real.
// Las editoriales del escenario llevan una marca única en el nombre para aislarlas con la búsqueda.
describe('CU-08 · Explorar Editoriales Aliadas', () => {
  let ctx: CtxApp;
  const marca = `Zorro${randomUUID().slice(0, 6)}`;
  const e: Record<'propia' | 'aliada' | 'vacia' | 'inactiva', { id: string; slug: string }> = {} as never;
  const nivel: Record<string, string> = {};

  const lista = (query: Record<string, unknown> = {}) => ctx.request.get('/api/v1/editoriales').query({ q: marca, ...query });
  const slugs = (body: { datos: { slug: string }[] }) => body.datos.map((x) => x.slug);

  async function editorial(clave: keyof typeof e, nombre: string, extra: { propia?: boolean; activa?: boolean } = {}) {
    const slug = `${marca.toLowerCase()}-${clave}`;
    const r = await ctx.pg.query<{ id: string }>(
      `INSERT INTO editorial_partners (name, slug, description, logo_url, is_own_brand, is_active, contact_email, wholesale_margin_pct, external_website_url)
       VALUES ($1, $2, $3, 'https://logo.test/x.png', $4, $5, 'compras@interno.test', 35, 'https://tienda-externa.test') RETURNING id`,
      [`${nombre} ${marca}`, slug, `Descripción de ${nombre}`, extra.propia ?? false, extra.activa ?? true],
    );
    e[clave] = { id: r.rows[0]!.id, slug };
  }

  async function juego(titulo: string, editorialId: string, opciones: { activo?: boolean; stock?: number; nivel?: string } = {}) {
    const r = await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, sku, price, stock, weight_grams, editorial_partner_id, is_active)
       VALUES ($1, $2, 9000, $3, 400, $4, $5) RETURNING id`,
      [`${titulo} ${marca}`, `${marca}-${randomUUID().slice(0, 6)}`, opciones.stock ?? 3, editorialId, opciones.activo ?? true],
    );
    if (opciones.nivel) {
      await ctx.pg.query(`INSERT INTO product_levels (product_id, level_id) VALUES ($1, $2)`, [r.rows[0]!.id, nivel[opciones.nivel]]);
    }
    return r.rows[0]!.id;
  }

  beforeAll(async () => {
    ctx = await levantarApp();
    for (const r of (await ctx.pg.query<{ id: string; name: string }>(`SELECT id, name FROM levels`)).rows) nivel[r.name] = r.id;

    await editorial('propia', 'Acalud Ediciones', { propia: true });
    await editorial('aliada', 'Alfa Aliada');
    await editorial('vacia', 'Beta Nueva');
    await editorial('inactiva', 'Gamma Baja', { activa: false });

    await juego('Sumas', e.propia.id, { nivel: 'Primaria' });
    await juego('Palabras', e.aliada.id, { nivel: 'Primaria' });
    await juego('Átomos', e.aliada.id, { nivel: 'Secundaria', stock: 0 });
    await juego('Retirado', e.aliada.id, { activo: false, nivel: 'Secundaria' }); // no cuenta (RN-08.3)
    await juego('Huérfano', e.inactiva.id);
  });

  afterAll(async () => {
    await ctx?.detener();
  });

  describe('Directorio (pasos 2–3, A1)', () => {
    it('lista solo las activas, con la propia primero y después las aliadas por nombre', async () => {
      const res = await lista();
      expect(res.status).toBe(200);
      expect(slugs(res.body)).toEqual([e.propia.slug, e.aliada.slug, e.vacia.slug]);
    });

    it('cada tarjeta trae sello de origen y la cantidad de juegos activos', async () => {
      const { datos } = (await lista()).body as { datos: { slug: string; propia: boolean; juegos_activos: number; nombre: string; logo_url: string }[] };
      const por = (s: string) => datos.find((d) => d.slug === s)!;
      expect(por(e.propia.slug).propia).toBe(true);
      expect(por(e.aliada.slug).propia).toBe(false);
      expect(por(e.aliada.slug).juegos_activos).toBe(2); // el juego dado de baja no cuenta
      expect(por(e.vacia.slug).juegos_activos).toBe(0);
      expect(por(e.aliada.slug).logo_url).toBe('https://logo.test/x.png');
    });

    it('RN-08.2 / RN-07: no expone el correo, el margen mayorista ni el sitio externo', async () => {
      const res = await lista();
      const crudo = JSON.stringify(res.body);
      expect(crudo).not.toMatch(/contact_email|wholesale_margin|compras@interno|sitio_web|tienda-externa/);
      const perfil = await ctx.request.get(`/api/v1/editoriales/${e.aliada.slug}`);
      expect(JSON.stringify(perfil.body)).not.toMatch(/contact_email|wholesale_margin|compras@interno|sitio_web|tienda-externa/);
    });

    it('busca por nombre, sin distinguir mayúsculas', async () => {
      const res = await lista({ q: `alfa aliada ${marca.toUpperCase()}` });
      expect(slugs(res.body)).toEqual([e.aliada.slug]);
    });

    it('los comodines del buscador son texto literal', async () => {
      const res = await ctx.request.get('/api/v1/editoriales').query({ q: '%' });
      expect(res.status).toBe(200);
      expect(slugs(res.body)).not.toContain(e.aliada.slug);
    });

    it('filtra por el nivel educativo en el que ofrece juegos activos', async () => {
      const primaria = await lista({ nivel: nivel['Primaria'] });
      expect(slugs(primaria.body)).toEqual([e.propia.slug, e.aliada.slug]);
      // "Retirado" es de Secundaria pero está dado de baja; "Átomos" sí cuenta.
      const secundaria = await lista({ nivel: nivel['Secundaria'] });
      expect(slugs(secundaria.body)).toEqual([e.aliada.slug]);
    });

    it('A1: sin coincidencias devuelve lista vacía, no error', async () => {
      const res = await lista({ q: 'no-existe-xyz' });
      expect(res.status).toBe(200);
      expect(res.body.datos).toEqual([]);
    });

    it('un nivel mal formado se rechaza con 422', async () => {
      const res = await lista({ nivel: 'no-es-uuid' });
      expect(res.status).toBe(422);
    });
  });

  describe('Perfil (pasos 5–6, A2, A3)', () => {
    it('devuelve el perfil público por slug, sin sesión', async () => {
      const res = await ctx.request.get(`/api/v1/editoriales/${e.aliada.slug}`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: e.aliada.id, slug: e.aliada.slug, propia: false, juegos_activos: 2 });
      expect(res.body.descripcion).toBe('Descripción de Alfa Aliada');
    });

    it('A2: una editorial sin juegos activos igual tiene perfil', async () => {
      const res = await ctx.request.get(`/api/v1/editoriales/${e.vacia.slug}`);
      expect(res.status).toBe(200);
      expect(res.body.juegos_activos).toBe(0);
    });

    it('A3: slug de una editorial inactiva → 404', async () => {
      expect((await ctx.request.get(`/api/v1/editoriales/${e.inactiva.slug}`)).status).toBe(404);
    });

    it('A3: slug inexistente → 404', async () => {
      expect((await ctx.request.get('/api/v1/editoriales/no-existe-para-nada')).status).toBe(404);
    });

    it('RNF-02: un slug con caracteres raros se rechaza antes de consultar (404)', async () => {
      expect((await ctx.request.get(`/api/v1/editoriales/${encodeURIComponent("x'; DROP TABLE users;--")}`)).status).toBe(404);
      expect((await ctx.request.get('/api/v1/editoriales/ALFA')).status).toBe(404);
    });

    it('es de solo lectura: no escribe en la auditoría', async () => {
      const antes = (await ctx.pg.query(`SELECT count(*)::int AS n FROM audit_log`)).rows[0].n;
      await ctx.request.get(`/api/v1/editoriales/${e.aliada.slug}`);
      await lista();
      const despues = (await ctx.pg.query(`SELECT count(*)::int AS n FROM audit_log`)).rows[0].n;
      expect(despues).toBe(antes);
    });
  });

  describe('Grilla de juegos de la editorial (RN-08.3)', () => {
    const juegos = (query: Record<string, unknown>) => ctx.request.get('/api/v1/catalogo/juegos').query(query);

    it('el catálogo filtrado por editorial trae solo sus juegos activos', async () => {
      const res = await juegos({ editorial: e.aliada.id });
      expect(res.body.datos.map((j: { nombre: string }) => j.nombre).sort()).toEqual([`Palabras ${marca}`, `Átomos ${marca}`].sort());
    });

    it('permite filtrar por nivel y por "solo con stock"', async () => {
      const porNivel = await juegos({ editorial: e.aliada.id, nivel: nivel['Secundaria'] });
      expect(porNivel.body.datos).toHaveLength(1);
      const conStock = await juegos({ editorial: e.aliada.id, con_stock: 'true' });
      expect(conStock.body.datos.map((j: { nombre: string }) => j.nombre)).toEqual([`Palabras ${marca}`]);
    });
  });

  describe('Favoritos de editorial (CU-09)', () => {
    it('"Mis favoritos" trae el slug para enlazar al perfil', async () => {
      const PW = 'Password123!';
      const email = `fav-${marca.toLowerCase()}@test.com`;
      await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Test User', acepta_terminos: true });
      await ctx.pg.query(`UPDATE users SET email_verified = true WHERE email = $1`, [email]);
      const login = await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW });
      const cookie = `acalud_sesion=${login.body.token}`;

      const alta = await ctx.request.post('/api/v1/favorites').set('Cookie', cookie).send({ editorial_id: e.aliada.id });
      expect(alta.status).toBe(201);
      const mis = await ctx.request.get('/api/v1/favorites').set('Cookie', cookie);
      expect(mis.body.find((f: { item_id: string }) => f.item_id === e.aliada.id).slug).toBe(e.aliada.slug);
    });
  });

  it('v1: las rutas viejas /editorial-partners ya no existen', async () => {
    expect((await ctx.request.get('/api/v1/editorial-partners')).status).toBe(404);
    expect((await ctx.request.post(`/api/v1/editorial-partners/${e.aliada.id}/click`)).status).toBe(404);
  });
});
