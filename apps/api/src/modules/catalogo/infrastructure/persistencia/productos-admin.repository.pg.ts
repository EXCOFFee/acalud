import type { PoolClient } from 'pg';
import { SkuDuplicado } from '../../domain/errores';
import type {
  FiltroProductosAdmin,
  PaginaProductosAdmin,
  ProductosAdminRepository,
} from '../../domain/ports/productos-admin.repository';
import type { DatosProducto, ProductoAdmin } from '../../domain/producto-admin';

const PG_VIOLACION_UNICIDAD = '23505';

interface FilaProducto {
  id: string;
  editorial_partner_id: string | null;
  editorial_nombre: string | null;
  sku: string | null;
  name: string;
  description: string;
  image_url: string | null;
  pedagogical_summary: string | null;
  continuity_plan_notes: string | null;
  tutorial_url: string | null;
  niveles: string[];
  materias: string[];
  habilidades: string[];
  min_age: number | null;
  max_age: number | null;
  min_players: number | null;
  max_players: number | null;
  duration_minutes: number | null;
  weight_grams: number | null;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  price: string;
  wholesale_threshold: number | null;
  wholesale_discount_percent: string | null;
  is_active: boolean;
  stock: number;
  created_at: Date;
  updated_at: Date;
}

const SELECT_DETALLE = `
  SELECT p.*, e.name AS editorial_nombre,
         ARRAY(SELECT level_id::text FROM product_levels WHERE product_id = p.id ORDER BY level_id) AS niveles,
         ARRAY(SELECT subject_id::text FROM product_subjects WHERE product_id = p.id ORDER BY subject_id) AS materias,
         ARRAY(SELECT soft_skill_id::text FROM product_soft_skills WHERE product_id = p.id ORDER BY soft_skill_id) AS habilidades
    FROM products p
    LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id`;

// Los productos v1 pueden no tener cargados los campos que v2 vuelve obligatorios: se devuelven
// en 0 / '' para que el formulario los muestre vacíos y el Administrador los complete al editar.
function aProducto(f: FilaProducto): ProductoAdmin {
  return {
    id: f.id,
    editorialId: f.editorial_partner_id ?? '',
    editorialNombre: f.editorial_nombre,
    sku: f.sku ?? '',
    titulo: f.name,
    descripcion: f.description,
    imagenUrl: f.image_url,
    resumenPedagogico: f.pedagogical_summary ?? '',
    notasContinuidad: f.continuity_plan_notes,
    tutorialUrl: f.tutorial_url,
    nivelesIds: f.niveles,
    materiasIds: f.materias,
    habilidadesIds: f.habilidades,
    edadMinima: f.min_age ?? 0,
    edadMaxima: f.max_age,
    jugadoresMin: f.min_players ?? 0,
    jugadoresMax: f.max_players ?? 0,
    duracionMinutos: f.duration_minutes ?? 0,
    pesoGramos: f.weight_grams ?? 0,
    largoCm: f.length_cm,
    anchoCm: f.width_cm,
    altoCm: f.height_cm,
    precio: Number(f.price),
    umbralMayorista: f.wholesale_threshold,
    descuentoMayoristaPct: f.wholesale_discount_percent === null ? null : Number(f.wholesale_discount_percent),
    activo: f.is_active,
    stock: f.stock,
    creadoEn: f.created_at,
    actualizadoEn: f.updated_at,
  };
}

/** Parámetros comunes de alta y edición, en el orden de las columnas de abajo. */
function valores(d: DatosProducto, marcaPropia: boolean): unknown[] {
  return [
    d.editorialId,
    d.sku,
    d.titulo,
    d.descripcion,
    d.imagenUrl,
    d.resumenPedagogico,
    d.notasContinuidad,
    d.tutorialUrl,
    d.edadMinima,
    d.edadMaxima,
    d.jugadoresMin,
    d.jugadoresMax,
    d.duracionMinutos,
    d.pesoGramos,
    d.largoCm,
    d.anchoCm,
    d.altoCm,
    d.precio,
    d.umbralMayorista,
    d.descuentoMayoristaPct,
    d.activo,
    marcaPropia,
  ];
}

export class ProductosAdminRepositoryPg implements ProductosAdminRepository {
  constructor(private readonly client: PoolClient) {}

  async listar(filtro: FiltroProductosAdmin): Promise<PaginaProductosAdmin> {
    const valoresFiltro: unknown[] = [];
    const condiciones: string[] = [];
    if (filtro.q) {
      valoresFiltro.push(`%${filtro.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      condiciones.push(`(p.name ILIKE $${valoresFiltro.length} OR p.sku ILIKE $${valoresFiltro.length})`);
    }
    if (filtro.editorialId) {
      valoresFiltro.push(filtro.editorialId);
      condiciones.push(`p.editorial_partner_id = $${valoresFiltro.length}`);
    }
    if (filtro.nivelId) {
      valoresFiltro.push(filtro.nivelId);
      condiciones.push(`EXISTS (SELECT 1 FROM product_levels pl WHERE pl.product_id = p.id AND pl.level_id = $${valoresFiltro.length})`);
    }
    if (filtro.activo !== undefined) {
      valoresFiltro.push(filtro.activo);
      condiciones.push(`p.is_active = $${valoresFiltro.length}`);
    }
    const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
    const n = valoresFiltro.length;
    const datos = await this.client.query<{
      id: string;
      sku: string | null;
      name: string;
      editorial_nombre: string | null;
      price: string;
      stock: number;
      is_active: boolean;
      wholesale_threshold: number | null;
      wholesale_discount_percent: string | null;
    }>(
      `SELECT p.id, p.sku, p.name, e.name AS editorial_nombre, p.price, p.stock, p.is_active,
              p.wholesale_threshold, p.wholesale_discount_percent
         FROM products p LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
         ${where}
        ORDER BY lower(p.name)
        LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...valoresFiltro, filtro.tamanio, (filtro.pagina - 1) * filtro.tamanio],
    );
    const total = await this.client.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM products p ${where}`,
      valoresFiltro,
    );
    return {
      datos: datos.rows.map((f) => ({
        id: f.id,
        sku: f.sku,
        titulo: f.name,
        editorialNombre: f.editorial_nombre,
        precio: Number(f.price),
        stock: f.stock,
        activo: f.is_active,
        umbralMayorista: f.wholesale_threshold,
        descuentoMayoristaPct: f.wholesale_discount_percent === null ? null : Number(f.wholesale_discount_percent),
      })),
      total: total.rows[0]?.total ?? 0,
    };
  }

  async existeProducto(id: string): Promise<boolean> {
    const r = await this.client.query('SELECT 1 FROM products WHERE id = $1', [id]);
    return (r.rowCount ?? 0) > 0;
  }

  async buscarPorId(id: string): Promise<ProductoAdmin | null> {
    const r = await this.client.query<FilaProducto>(`${SELECT_DETALLE} WHERE p.id = $1`, [id]);
    return r.rows[0] ? aProducto(r.rows[0]) : null;
  }

  async editorialVigente(editorialId: string): Promise<{ marcaPropia: boolean } | null> {
    const r = await this.client.query<{ is_own_brand: boolean }>(
      `SELECT is_own_brand FROM editorial_partners WHERE id = $1 AND is_active`,
      [editorialId],
    );
    return r.rows[0] ? { marcaPropia: r.rows[0].is_own_brand } : null;
  }

  async contarExistentes(tabla: 'levels' | 'subjects' | 'soft_skills', ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    // `tabla` viene de un tipo cerrado del dominio, nunca del usuario.
    const r = await this.client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${tabla} WHERE id = ANY($1::uuid[])`, [ids]);
    return r.rows[0]?.n ?? 0;
  }

  async crear(d: DatosProducto, marcaPropia: boolean): Promise<string> {
    try {
      // RN-30.2: nace con stock 0 (lo carga CU-31). RN-07: sin URL externa de compra.
      const r = await this.client.query<{ id: string }>(
        `INSERT INTO products
           (editorial_partner_id, sku, name, description, image_url, pedagogical_summary,
            continuity_plan_notes, tutorial_url, min_age, max_age, min_players, max_players,
            duration_minutes, weight_grams, length_cm, width_cm, height_cm, price,
            wholesale_threshold, wholesale_discount_percent, is_active, is_own_brand,
            stock, external_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18,
                 $19, $20, $21, $22, 0, NULL)
         RETURNING id`,
        valores(d, marcaPropia),
      );
      return r.rows[0]!.id;
    } catch (e) {
      throw this.mapearError(e);
    }
  }

  async actualizar(id: string, d: DatosProducto, marcaPropia: boolean): Promise<boolean> {
    try {
      // RN-30.2: el stock NO figura en el UPDATE.
      const r = await this.client.query(
        `UPDATE products SET
           editorial_partner_id = $2, sku = $3, name = $4, description = $5, image_url = $6,
           pedagogical_summary = $7, continuity_plan_notes = $8, tutorial_url = $9, min_age = $10,
           max_age = $11, min_players = $12, max_players = $13, duration_minutes = $14,
           weight_grams = $15, length_cm = $16, width_cm = $17, height_cm = $18, price = $19,
           wholesale_threshold = $20, wholesale_discount_percent = $21, is_active = $22,
           is_own_brand = $23, external_url = NULL
         WHERE id = $1`,
        [id, ...valores(d, marcaPropia)],
      );
      return (r.rowCount ?? 0) > 0;
    } catch (e) {
      throw this.mapearError(e);
    }
  }

  async sincronizarEtiquetas(
    id: string,
    d: Pick<DatosProducto, 'nivelesIds' | 'materiasIds' | 'habilidadesIds'>,
  ): Promise<void> {
    await this.client.query(`DELETE FROM product_levels WHERE product_id = $1`, [id]);
    await this.client.query(`DELETE FROM product_subjects WHERE product_id = $1`, [id]);
    await this.client.query(`DELETE FROM product_soft_skills WHERE product_id = $1`, [id]);
    await this.client.query(`INSERT INTO product_levels (product_id, level_id) SELECT $1, unnest($2::uuid[])`, [id, d.nivelesIds]);
    await this.client.query(`INSERT INTO product_subjects (product_id, subject_id) SELECT $1, unnest($2::uuid[])`, [id, d.materiasIds]);
    await this.client.query(`INSERT INTO product_soft_skills (product_id, soft_skill_id) SELECT $1, unnest($2::uuid[])`, [
      id,
      d.habilidadesIds,
    ]);
  }

  async cambiarEstado(id: string, activo: boolean): Promise<boolean> {
    const r = await this.client.query(`UPDATE products SET is_active = $2 WHERE id = $1`, [id, activo]);
    return (r.rowCount ?? 0) > 0;
  }

  private mapearError(e: unknown): unknown {
    const err = e as { code?: string; constraint?: string };
    if (err.code === PG_VIOLACION_UNICIDAD && err.constraint === 'uq_products_sku') return new SkuDuplicado();
    return e;
  }
}
