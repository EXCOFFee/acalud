import type { Pool, PoolClient } from 'pg';
import type { DatosJuego, LineaConJuego } from '../../domain/carrito';
import type { CarritoRepository, CarritoTransaccional } from '../../domain/ports/carrito.repository';

type Ejecutor = Pool | PoolClient;

/**
 * El carrito B2C es el personal: `institution_context_id IS NULL`. La columna y el índice
 * compuesto del carrito institucional quedan hasta el retiro de Fase 2 (V45); el árbitro del
 * upsert es el índice parcial del carrito personal (uno por cuenta).
 */
const CONFLICTO_PERSONAL = 'ON CONFLICT (user_id) WHERE institution_context_id IS NULL';

/**
 * Datos del juego que se leen en vivo (RN-10.5). `stock` es el stock comercial (V43); un juego
 * de editorial inactiva no está disponible (V42). El descuento por volumen es un solo tramo en
 * columnas del producto (Δ2).
 */
export const COLUMNAS_JUEGO = `
  p.id AS juego_id, p.name AS nombre, p.price::float8 AS precio_lista, p.stock AS stock_actual,
  p.image_url AS imagen_url, e.name AS editorial,
  (p.is_active AND (e.id IS NULL OR e.is_active)) AS activo,
  CASE WHEN p.wholesale_threshold IS NOT NULL THEN
    json_build_array(json_build_object(
      'cantidad_minima', p.wholesale_threshold,
      'descuento_pct', p.wholesale_discount_percent::float8))
  ELSE '[]'::json END AS tramos`;

export class CarritoRepositoryPg implements CarritoRepository {
  constructor(private readonly db: Ejecutor) {}

  async verLineas(cuentaId: string): Promise<LineaConJuego[]> {
    const r = await this.db.query<LineaConJuego>(
      `SELECT ${COLUMNAS_JUEGO}, ci.quantity AS cantidad
         FROM carts c
         JOIN cart_items ci ON ci.cart_id = c.id
         JOIN products p ON p.id = ci.product_id
         LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
        WHERE c.user_id = $1 AND c.institution_context_id IS NULL
        ORDER BY ci.created_at, ci.id`,
      [cuentaId],
    );
    return r.rows;
  }

  async datosJuegos(ids: string[]): Promise<Map<string, DatosJuego>> {
    if (ids.length === 0) return new Map();
    const r = await this.db.query<DatosJuego>(
      `SELECT ${COLUMNAS_JUEGO}
         FROM products p
         LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
        WHERE p.id = ANY($1::uuid[])`,
      [ids],
    );
    return new Map(r.rows.map((j) => [j.juego_id, j]));
  }

  async asegurarCarrito(cuentaId: string): Promise<string> {
    // DO UPDATE (y no DO NOTHING) para tocar `updated_at` y bloquear la fila hasta el COMMIT.
    const r = await this.db.query<{ id: string }>(
      `INSERT INTO carts (user_id) VALUES ($1)
       ${CONFLICTO_PERSONAL}
       DO UPDATE SET updated_at = now()
       RETURNING id`,
      [cuentaId],
    );
    const fila = r.rows[0];
    if (fila === undefined) throw new Error('el upsert de carrito no devolvió id');
    return fila.id;
  }

  async cantidadEnCarrito(carritoId: string, juegoId: string): Promise<number> {
    const r = await this.db.query<{ quantity: number }>(
      `SELECT quantity FROM cart_items WHERE cart_id = $1 AND product_id = $2`,
      [carritoId, juegoId],
    );
    return r.rows[0]?.quantity ?? 0;
  }

  async fijarLinea(carritoId: string, juegoId: string, cantidad: number): Promise<void> {
    await this.db.query(
      `INSERT INTO cart_items (cart_id, product_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (cart_id, product_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [carritoId, juegoId, cantidad],
    );
  }

  async quitarLinea(carritoId: string, juegoId: string): Promise<void> {
    await this.db.query(`DELETE FROM cart_items WHERE cart_id = $1 AND product_id = $2`, [
      carritoId,
      juegoId,
    ]);
  }
}

/** Unidad de trabajo del carrito (RNF-03): BEGIN/COMMIT, y ROLLBACK ante cualquier error (A7). */
export class CarritoTransaccionalPg implements CarritoTransaccional {
  constructor(private readonly pool: Pool) {}

  async transaccion<T>(fn: (repo: CarritoRepository) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const resultado = await fn(new CarritoRepositoryPg(client));
      await client.query('COMMIT');
      return resultado;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
