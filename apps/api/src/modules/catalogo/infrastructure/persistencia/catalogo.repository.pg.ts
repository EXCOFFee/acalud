import type { Pool, PoolClient } from 'pg';
import {
  descuentoVolumen,
  distribucionEstrellas,
  ESTADOS_RESENA_VISIBLES,
  type FiltroCatalogo,
  type FiltrosDisponibles,
  type JuegoDetalle,
  type JuegoResumen,
  type OrdenCatalogo,
  type PaginaJuegos,
  patronBusqueda,
  redondearPromedio,
} from '../../domain/juego';
import type { CatalogoRepository } from '../../domain/ports/catalogo.repository';

type Ejecutor = Pool | PoolClient;

class Parametros {
  readonly valores: unknown[] = [];
  agregar(v: unknown): string {
    this.valores.push(v);
    return `$${this.valores.length}`;
  }
}

const VISIBLES = ESTADOS_RESENA_VISIBLES.map((e) => `'${e}'`).join(', ');

// Producto activo de una editorial activa (precondición del CU). Sin editorial: se muestra igual.
const DESDE = `FROM products p
  LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
  LEFT JOIN LATERAL (
    SELECT avg(r.rating)::float8 AS promedio, count(*)::int AS cantidad
      FROM reviews r WHERE r.product_id = p.id AND r.moderation_status IN (${VISIBLES})
  ) cal ON true`;
const BASE = `p.is_active = true AND (e.id IS NULL OR e.is_active = true)`;

// RN-07.1: proyección estricta; nunca costos ni flota de comodato.
const TARJETA = `p.id, p.name AS nombre, p.image_url AS imagen_url,
  e.id AS editorial_id, e.name AS editorial_nombre, e.slug AS editorial_slug,
  (SELECT coalesce(json_agg(l.name ORDER BY l.display_order), '[]'::json)
     FROM product_levels pl JOIN levels l ON l.id = pl.level_id WHERE pl.product_id = p.id) AS niveles,
  (SELECT coalesce(json_agg(m.name ORDER BY m.name), '[]'::json)
     FROM product_subjects pm JOIN subjects m ON m.id = pm.subject_id WHERE pm.product_id = p.id) AS materias,
  (SELECT coalesce(json_agg(s.name ORDER BY s.name), '[]'::json)
     FROM product_soft_skills ps JOIN soft_skills s ON s.id = ps.soft_skill_id WHERE ps.product_id = p.id) AS habilidades,
  p.min_age AS edad_min, p.max_age AS edad_max, p.min_players AS jugadores_min, p.max_players AS jugadores_max,
  p.duration_minutes AS duracion_minutos, cal.promedio, cal.cantidad,
  p.price::float8 AS precio, p.wholesale_threshold AS umbral, p.wholesale_discount_percent::float8 AS descuento_pct,
  (p.stock > 0) AS con_stock`;

// V38: "Recomendados" = con stock primero, después mejor calificados (más reseñas desempata), después nuevos.
const ORDEN: Record<OrdenCatalogo, string> = {
  relevancia: '(p.stock > 0) DESC, cal.promedio DESC NULLS LAST, cal.cantidad DESC, p.created_at DESC, p.id',
  calificacion: 'cal.promedio DESC NULLS LAST, cal.cantidad DESC, p.name, p.id',
  precio_asc: 'p.price ASC, p.name, p.id',
  precio_desc: 'p.price DESC, p.name, p.id',
  recientes: 'p.created_at DESC, p.id',
};

interface FilaTarjeta {
  id: string;
  nombre: string;
  imagen_url: string | null;
  editorial_id: string | null;
  editorial_nombre: string | null;
  editorial_slug: string | null;
  niveles: string[];
  materias: string[];
  habilidades: string[];
  edad_min: number | null;
  edad_max: number | null;
  jugadores_min: number | null;
  jugadores_max: number | null;
  duracion_minutos: number | null;
  promedio: number | null;
  cantidad: number;
  precio: number;
  umbral: number | null;
  descuento_pct: number | null;
  con_stock: boolean;
}

function tarjeta(f: FilaTarjeta): JuegoResumen {
  return {
    id: f.id,
    nombre: f.nombre,
    imagen_url: f.imagen_url,
    editorial: f.editorial_id === null ? null : { id: f.editorial_id, nombre: f.editorial_nombre ?? '', slug: f.editorial_slug },
    niveles: f.niveles,
    materias: f.materias,
    habilidades: f.habilidades,
    edad_min: f.edad_min,
    edad_max: f.edad_max,
    jugadores_min: f.jugadores_min,
    jugadores_max: f.jugadores_max,
    duracion_minutos: f.duracion_minutos,
    calificacion: { promedio: redondearPromedio(f.promedio), cantidad: f.cantidad },
    precio: f.precio,
    descuento_volumen: descuentoVolumen(f.umbral, f.descuento_pct),
    con_stock: f.con_stock,
  };
}

/** Condiciones del paso 5. Dentro de un mismo filtro las opciones se suman (O); entre filtros se cruzan (Y). */
function condiciones(p: Parametros, f: FiltroCatalogo): string[] {
  const c: string[] = [];
  if (f.q !== undefined) {
    const patron = p.agregar(patronBusqueda(f.q));
    c.push(`(p.name ILIKE ${patron} ESCAPE '\\' OR p.pedagogical_summary ILIKE ${patron} ESCAPE '\\' OR p.description ILIKE ${patron} ESCAPE '\\')`);
  }
  if (f.niveles.length > 0) c.push(`EXISTS (SELECT 1 FROM product_levels x WHERE x.product_id = p.id AND x.level_id = ANY(${p.agregar(f.niveles)}::uuid[]))`);
  if (f.materias.length > 0) c.push(`EXISTS (SELECT 1 FROM product_subjects x WHERE x.product_id = p.id AND x.subject_id = ANY(${p.agregar(f.materias)}::uuid[]))`);
  if (f.habilidades.length > 0) c.push(`EXISTS (SELECT 1 FROM product_soft_skills x WHERE x.product_id = p.id AND x.soft_skill_id = ANY(${p.agregar(f.habilidades)}::uuid[]))`);
  if (f.editoriales.length > 0) c.push(`p.editorial_partner_id = ANY(${p.agregar(f.editoriales)}::uuid[])`);
  // Edad y jugadores: un extremo sin cargar queda abierto (un "8+" no tiene edad máxima).
  if (f.edad !== undefined) {
    const v = p.agregar(f.edad);
    c.push(`(p.min_age IS NULL OR p.min_age <= ${v}) AND (p.max_age IS NULL OR p.max_age >= ${v})`);
  }
  if (f.jugadores !== undefined) {
    const v = p.agregar(f.jugadores);
    c.push(`(p.min_players IS NULL OR p.min_players <= ${v}) AND (p.max_players IS NULL OR p.max_players >= ${v})`);
  }
  // Duración máxima: si el juego no la informa, no se puede garantizar que entre en el tiempo pedido.
  if (f.duracionMax !== undefined) c.push(`p.duration_minutes <= ${p.agregar(f.duracionMax)}`);
  if (f.precioMin !== undefined) c.push(`p.price >= ${p.agregar(f.precioMin)}`);
  if (f.precioMax !== undefined) c.push(`p.price <= ${p.agregar(f.precioMax)}`);
  if (f.soloConStock) c.push('p.stock > 0');
  return c;
}

export class CatalogoRepositoryPg implements CatalogoRepository {
  constructor(private readonly db: Ejecutor) {}

  async listarPublicados(f: FiltroCatalogo): Promise<PaginaJuegos> {
    const p = new Parametros();
    const where = [BASE, ...condiciones(p, f)].join(' AND ');
    const total = await this.db.query<{ total: number }>(`SELECT count(*)::int AS total ${DESDE} WHERE ${where}`, p.valores);
    const lim = p.agregar(f.tamanio);
    const off = p.agregar((f.pagina - 1) * f.tamanio);
    const datos = await this.db.query<FilaTarjeta>(
      `SELECT ${TARJETA} ${DESDE} WHERE ${where} ORDER BY ${ORDEN[f.orden]} LIMIT ${lim} OFFSET ${off}`,
      p.valores,
    );
    return { datos: datos.rows.map(tarjeta), total: total.rows[0]?.total ?? 0 };
  }

  async similares(id: string, limite: number): Promise<JuegoResumen[]> {
    const existe = await this.db.query(`SELECT 1 FROM products WHERE id = $1`, [id]);
    const parecido =
      existe.rowCount === 0
        ? ''
        : `AND p.id <> $1 AND (
             EXISTS (SELECT 1 FROM product_levels a JOIN product_levels b ON b.level_id = a.level_id
                      WHERE a.product_id = $1 AND b.product_id = p.id)
          OR EXISTS (SELECT 1 FROM product_subjects a JOIN product_subjects b ON b.subject_id = a.subject_id
                      WHERE a.product_id = $1 AND b.product_id = p.id))`;
    const r = await this.db.query<FilaTarjeta>(
      `SELECT ${TARJETA} ${DESDE} WHERE ${BASE} AND ($1::uuid IS NOT NULL) ${parecido}
        ORDER BY ${ORDEN.relevancia} LIMIT $2`,
      [id, limite],
    );
    return r.rows.map(tarjeta);
  }

  async verPublicado(id: string): Promise<JuegoDetalle | null> {
    const r = await this.db.query<{
      id: string;
      sku: string | null;
      nombre: string;
      descripcion: string | null;
      imagen_url: string | null;
      editorial: { id: string; nombre: string; slug: string | null; logo_url: string | null; propia: boolean } | null;
      precio: number;
      umbral: number | null;
      descuento_pct: number | null;
      stock: number;
      resumen_pedagogico: string | null;
      plan_continuidad: string | null;
      tutorial_url: string | null;
      niveles: { id: string; nombre: string }[];
      materias: { id: string; nombre: string }[];
      habilidades: { id: string; nombre: string; descripcion: string | null }[];
      edad_min: number | null;
      edad_max: number | null;
      jugadores_min: number | null;
      jugadores_max: number | null;
      duracion_minutos: number | null;
      peso_gramos: number | null;
      largo: number | null;
      ancho: number | null;
      alto: number | null;
      promedio: number | null;
      cantidad: number;
      distribucion: { estrellas: number; cantidad: number }[];
    }>(
      `SELECT p.id, p.sku, p.name AS nombre, p.description AS descripcion, p.image_url AS imagen_url,
              CASE WHEN e.id IS NULL THEN NULL ELSE json_build_object(
                'id', e.id, 'nombre', e.name, 'slug', e.slug, 'logo_url', e.logo_url, 'propia', e.is_own_brand) END AS editorial,
              p.price::float8 AS precio, p.wholesale_threshold AS umbral, p.wholesale_discount_percent::float8 AS descuento_pct,
              greatest(p.stock, 0) AS stock,
              p.pedagogical_summary AS resumen_pedagogico, p.continuity_plan_notes AS plan_continuidad, p.tutorial_url,
              (SELECT coalesce(json_agg(json_build_object('id', l.id, 'nombre', l.name) ORDER BY l.display_order), '[]'::json)
                 FROM product_levels pl JOIN levels l ON l.id = pl.level_id WHERE pl.product_id = p.id) AS niveles,
              (SELECT coalesce(json_agg(json_build_object('id', s.id, 'nombre', s.name) ORDER BY s.name), '[]'::json)
                 FROM product_subjects ps JOIN subjects s ON s.id = ps.subject_id WHERE ps.product_id = p.id) AS materias,
              (SELECT coalesce(json_agg(json_build_object('id', h.id, 'nombre', h.name, 'descripcion', h.description) ORDER BY h.name), '[]'::json)
                 FROM product_soft_skills ph JOIN soft_skills h ON h.id = ph.soft_skill_id WHERE ph.product_id = p.id) AS habilidades,
              p.min_age AS edad_min, p.max_age AS edad_max, p.min_players AS jugadores_min, p.max_players AS jugadores_max,
              p.duration_minutes AS duracion_minutos, p.weight_grams AS peso_gramos,
              p.length_cm AS largo, p.width_cm AS ancho, p.height_cm AS alto,
              cal.promedio, cal.cantidad,
              (SELECT coalesce(json_agg(json_build_object('estrellas', d.rating, 'cantidad', d.n)), '[]'::json)
                 FROM (SELECT rating, count(*)::int AS n FROM reviews
                        WHERE product_id = p.id AND moderation_status IN (${VISIBLES}) GROUP BY rating) d) AS distribucion
         ${DESDE}
        WHERE p.id = $1 AND ${BASE}`,
      [id],
    );
    const f = r.rows[0];
    if (!f) return null;
    return {
      id: f.id,
      sku: f.sku,
      nombre: f.nombre,
      descripcion: f.descripcion ?? '',
      imagen_url: f.imagen_url,
      editorial: f.editorial,
      precio: f.precio,
      descuento_volumen: descuentoVolumen(f.umbral, f.descuento_pct),
      stock: f.stock,
      resumen_pedagogico: f.resumen_pedagogico,
      plan_continuidad: f.plan_continuidad,
      tutorial_url: f.tutorial_url,
      niveles: f.niveles,
      materias: f.materias,
      habilidades: f.habilidades,
      edad_min: f.edad_min,
      edad_max: f.edad_max,
      jugadores_min: f.jugadores_min,
      jugadores_max: f.jugadores_max,
      duracion_minutos: f.duracion_minutos,
      peso_gramos: f.peso_gramos,
      dimensiones_cm: f.largo !== null && f.ancho !== null && f.alto !== null ? { largo: f.largo, ancho: f.ancho, alto: f.alto } : null,
      calificacion: {
        promedio: redondearPromedio(f.promedio),
        cantidad: f.cantidad,
        distribucion: distribucionEstrellas(f.distribucion),
      },
    };
  }

  async filtros(): Promise<Omit<FiltrosDisponibles, 'perfil_docente'>> {
    const [niveles, materias, habilidades, editoriales] = await Promise.all([
      this.db.query<{ id: string; nombre: string }>(`SELECT id, name AS nombre FROM levels ORDER BY display_order, name`),
      this.db.query<{ id: string; nombre: string }>(`SELECT id, name AS nombre FROM subjects ORDER BY name`),
      this.db.query<{ id: string; nombre: string; descripcion: string | null }>(
        `SELECT id, name AS nombre, description AS descripcion FROM soft_skills ORDER BY name`,
      ),
      this.db.query<{ id: string; nombre: string; slug: string | null; propia: boolean }>(
        `SELECT id, name AS nombre, slug, is_own_brand AS propia FROM editorial_partners WHERE is_active = true ORDER BY name`,
      ),
    ]);
    return { niveles: niveles.rows, materias: materias.rows, habilidades: habilidades.rows, editoriales: editoriales.rows };
  }

  async perfilDocente(usuarioId: string): Promise<{ niveles: string[]; materias: string[] }> {
    const [n, m] = await Promise.all([
      this.db.query<{ id: string }>(`SELECT level_id AS id FROM teacher_profile_levels WHERE teacher_user_id = $1`, [usuarioId]),
      this.db.query<{ id: string }>(`SELECT subject_id AS id FROM teacher_profile_subjects WHERE teacher_user_id = $1`, [usuarioId]),
    ]);
    return { niveles: n.rows.map((x) => x.id), materias: m.rows.map((x) => x.id) };
  }
}
