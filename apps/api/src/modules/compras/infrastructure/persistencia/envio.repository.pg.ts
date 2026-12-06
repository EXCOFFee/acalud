import type { Pool } from 'pg';
import type { DatosEnvioProducto, EnvioRepository } from '../../domain/ports/envio.repository';

interface Fila {
  id: string;
  activo: boolean;
  weight_grams: number | null;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
}

export class EnvioRepositoryPg implements EnvioRepository {
  constructor(private readonly pool: Pool) {}

  async obtenerDatos(productoIds: string[]): Promise<Map<string, DatosEnvioProducto>> {
    if (productoIds.length === 0) return new Map();
    const r = await this.pool.query<Fila>(
      `SELECT p.id, (p.is_active AND (e.id IS NULL OR e.is_active)) AS activo,
              p.weight_grams, p.length_cm, p.width_cm, p.height_cm
         FROM products p
         LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
        WHERE p.id = ANY($1::uuid[])`,
      [productoIds],
    );
    return new Map(
      r.rows.map((f) => [
        f.id,
        { activo: f.activo, pesoGramos: f.weight_grams, largoCm: f.length_cm, anchoCm: f.width_cm, altoCm: f.height_cm },
      ]),
    );
  }
}
