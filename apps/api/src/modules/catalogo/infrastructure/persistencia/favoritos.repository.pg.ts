import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../../../platform/db/pg.module';
import type { DatosFavorito, Favorito, FavoritoResumen } from '../../domain/favorito';
import type { FavoritosRepository } from '../../domain/ports/favoritos.repository';

interface FilaFavorito {
  id: string;
  user_id: string;
  product_id: string | null;
  editorial_partner_id: string | null;
  created_at: Date;
}

function aFavorito(fila: FilaFavorito): Favorito {
  return {
    id: fila.id,
    userId: fila.user_id,
    productId: fila.product_id,
    editorialPartnerId: fila.editorial_partner_id,
    createdAt: fila.created_at,
  };
}

// Un juego se muestra en la tienda si está activo y su editorial (si tiene) también (CU-07).
const PRODUCTO_DISPONIBLE = `p.is_active = true AND (e.id IS NULL OR e.is_active = true)`;

@Injectable()
export class FavoritosRepositoryPg implements FavoritosRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async productoDisponible(id: string): Promise<boolean> {
    const r = await this.pool.query(
      `SELECT 1 FROM products p LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
        WHERE p.id = $1 AND ${PRODUCTO_DISPONIBLE}`,
      [id],
    );
    return (r.rowCount ?? 0) > 0;
  }

  async editorialDisponible(id: string): Promise<boolean> {
    const r = await this.pool.query('SELECT 1 FROM editorial_partners WHERE id = $1 AND is_active = true', [id]);
    return (r.rowCount ?? 0) > 0;
  }

  async crear(userId: string, datos: DatosFavorito): Promise<{ favorito: Favorito; creado: boolean }> {
    // A3: ON CONFLICT cubre el índice único parcial de producto y el de editorial; si ya estaba,
    // no devuelve fila y se lee el existente (mismo estado, sin error).
    const nuevo = await this.pool.query<FilaFavorito>(
      `INSERT INTO favorites (user_id, product_id, editorial_partner_id)
       VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING
       RETURNING id, user_id, product_id, editorial_partner_id, created_at`,
      [userId, datos.productId, datos.editorialPartnerId],
    );
    if (nuevo.rows[0]) return { favorito: aFavorito(nuevo.rows[0]), creado: true };
    const existente = await this.pool.query<FilaFavorito>(
      `SELECT id, user_id, product_id, editorial_partner_id, created_at FROM favorites
        WHERE user_id = $1 AND product_id IS NOT DISTINCT FROM $2 AND editorial_partner_id IS NOT DISTINCT FROM $3`,
      [userId, datos.productId, datos.editorialPartnerId],
    );
    return { favorito: aFavorito(existente.rows[0]!), creado: false };
  }

  async listarPropios(userId: string): Promise<FavoritoResumen[]> {
    const r = await this.pool.query<{
      id: string;
      product_id: string | null;
      editorial_partner_id: string | null;
      titulo: string;
      slug: string | null;
      created_at: Date;
      disponible: boolean;
      imagen_url: string | null;
      editorial: string | null;
      precio: number | null;
      stock: number | null;
      propia: boolean | null;
      juegos_activos: number | null;
    }>(
      `SELECT f.id, f.product_id, f.editorial_partner_id, f.created_at,
              COALESCE(p.name, ed.name) AS titulo,
              ed.slug,
              CASE WHEN p.id IS NOT NULL THEN (${PRODUCTO_DISPONIBLE.replace(/\be\./g, 'pe.')}) ELSE ed.is_active END AS disponible,
              COALESCE(p.image_url, ed.logo_url) AS imagen_url,
              pe.name AS editorial,
              p.price::float8 AS precio,
              CASE WHEN p.id IS NOT NULL THEN greatest(p.stock, 0) END AS stock,
              ed.is_own_brand AS propia,
              CASE WHEN ed.id IS NOT NULL
                   THEN (SELECT count(*)::int FROM products x WHERE x.editorial_partner_id = ed.id AND x.is_active = true) END AS juegos_activos
         FROM favorites f
         LEFT JOIN products p ON p.id = f.product_id
         LEFT JOIN editorial_partners pe ON pe.id = p.editorial_partner_id
         LEFT JOIN editorial_partners ed ON ed.id = f.editorial_partner_id
        WHERE f.user_id = $1
        ORDER BY f.created_at DESC, f.id`,
      [userId],
    );
    return r.rows.map((fila) => ({
      id: fila.id,
      tipo: fila.product_id !== null ? 'product' : 'editorial_partner',
      itemId: (fila.product_id ?? fila.editorial_partner_id)!,
      titulo: fila.titulo,
      slug: fila.slug,
      createdAt: fila.created_at,
      disponible: fila.disponible,
      imagenUrl: fila.imagen_url,
      editorial: fila.editorial,
      precio: fila.precio,
      stock: fila.stock,
      propia: fila.propia,
      juegosActivos: fila.juegos_activos,
    }));
  }

  async eliminar(userId: string, favoritoId: string): Promise<boolean> {
    const r = await this.pool.query('DELETE FROM favorites WHERE id = $1 AND user_id = $2', [favoritoId, userId]);
    return (r.rowCount ?? 0) > 0;
  }
}
