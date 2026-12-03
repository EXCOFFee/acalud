import type { PoolClient } from 'pg';
import { NivelNoB2bParaPaquete, NombrePaqueteDuplicado } from '../../domain/errores';
import type { DatosPaquete, PaqueteAdmin, PaquetesAdminRepository } from '../../domain/ports/paquetes-admin.repository';

const PG_VIOLACION_UNICIDAD = '23505';
const PG_VIOLACION_CHECK = '23514'; // RAISE del trigger RN-08 (migración 0025)

interface Fila {
  id: string;
  name: string;
  description: string;
  target_level_id: string;
  nivel_nombre: string;
  base_monthly_price: string;
  base_annual_price: string;
  included_workshops_qty: number;
  is_active: boolean;
  items: { producto_id: string; producto_nombre: string; cantidad: number }[] | null;
}

const SELECT = `
  SELECT lp.id, lp.name, lp.description, lp.target_level_id, l.name AS nivel_nombre,
         lp.base_monthly_price, lp.base_annual_price, lp.included_workshops_qty, lp.is_active,
         (SELECT json_agg(json_build_object('producto_id', i.product_id, 'producto_nombre', p.name, 'cantidad', i.quantity)
                          ORDER BY p.name)
            FROM ludoteca_package_items i JOIN products p ON p.id = i.product_id
           WHERE i.package_id = lp.id) AS items
    FROM ludoteca_packages lp JOIN levels l ON l.id = lp.target_level_id`;

function aPaquete(f: Fila): PaqueteAdmin {
  return {
    id: f.id,
    nombre: f.name,
    descripcion: f.description,
    nivelId: f.target_level_id,
    nivelNombre: f.nivel_nombre,
    precioMensual: Number(f.base_monthly_price),
    precioAnual: Number(f.base_annual_price),
    jornadasIncluidas: f.included_workshops_qty,
    activo: f.is_active,
    items: (f.items ?? []).map((i) => ({ productoId: i.producto_id, productoNombre: i.producto_nombre, cantidad: i.cantidad })),
  };
}

export class PaquetesAdminRepositoryPg implements PaquetesAdminRepository {
  constructor(private readonly client: PoolClient) {}

  async listar(): Promise<PaqueteAdmin[]> {
    const r = await this.client.query<Fila>(`${SELECT} ORDER BY l.display_order, lower(lp.name)`);
    return r.rows.map(aPaquete);
  }

  async buscar(id: string): Promise<PaqueteAdmin | null> {
    const r = await this.client.query<Fila>(`${SELECT} WHERE lp.id = $1`, [id]);
    return r.rows[0] ? aPaquete(r.rows[0]) : null;
  }

  async contarProductosActivos(ids: string[]): Promise<number> {
    const r = await this.client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM products WHERE id = ANY($1::uuid[]) AND is_active`,
      [ids],
    );
    return r.rows[0]?.n ?? 0;
  }

  async crear(d: DatosPaquete): Promise<string> {
    try {
      const r = await this.client.query<{ id: string }>(
        `INSERT INTO ludoteca_packages
           (name, description, target_level_id, base_monthly_price, base_annual_price, included_workshops_qty, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [d.nombre, d.descripcion, d.nivelId, d.precioMensual, d.precioAnual, d.jornadasIncluidas, d.activo],
      );
      return r.rows[0]!.id;
    } catch (e) {
      throw this.mapearError(e);
    }
  }

  async actualizar(id: string, d: DatosPaquete): Promise<boolean> {
    try {
      const r = await this.client.query(
        `UPDATE ludoteca_packages
            SET name = $2, description = $3, target_level_id = $4, base_monthly_price = $5,
                base_annual_price = $6, included_workshops_qty = $7, is_active = $8
          WHERE id = $1`,
        [id, d.nombre, d.descripcion, d.nivelId, d.precioMensual, d.precioAnual, d.jornadasIncluidas, d.activo],
      );
      return (r.rowCount ?? 0) > 0;
    } catch (e) {
      throw this.mapearError(e);
    }
  }

  async reemplazarItems(id: string, items: DatosPaquete['items']): Promise<void> {
    await this.client.query(`DELETE FROM ludoteca_package_items WHERE package_id = $1`, [id]);
    await this.client.query(
      `INSERT INTO ludoteca_package_items (package_id, product_id, quantity)
       SELECT $1, x.producto, x.cantidad FROM unnest($2::uuid[], $3::int[]) AS x(producto, cantidad)`,
      [id, items.map((i) => i.productoId), items.map((i) => i.cantidad)],
    );
  }

  private mapearError(e: unknown): unknown {
    const err = e as { code?: string; constraint?: string };
    if (err.code === PG_VIOLACION_UNICIDAD && err.constraint === 'ludoteca_packages_name_key') return new NombrePaqueteDuplicado();
    if (err.code === PG_VIOLACION_CHECK) return new NivelNoB2bParaPaquete(); // trigger RN-08 (A7)
    return e;
  }
}
