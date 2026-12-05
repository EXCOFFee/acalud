import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../../../platform/db/pg.module';
import type { EditorialesRepository } from '../../domain/ports/editoriales.repository';
import type { EditorialDetalle, EditorialResumen, FiltroEditoriales } from '../../domain/editorial';
import { patronBusqueda } from '../../domain/juego';

interface FilaEditorial {
  id: string;
  slug: string;
  name: string;
  logo_url: string | null;
  description: string | null;
  is_own_brand: boolean;
  juegos: number;
}

// RNF-02: las columnas se listan una por una. Nunca `e.*`: contact_email y wholesale_margin_pct
// (RN-08.2) no pueden salir de esta consulta ni por descuido.
const COLUMNAS = `e.id, e.slug, e.name, e.logo_url, e.description, e.is_own_brand,
  (SELECT count(*)::int FROM products p WHERE p.editorial_partner_id = e.id AND p.is_active = true) AS juegos`;

function aResumen(f: FilaEditorial): EditorialResumen {
  return {
    id: f.id,
    slug: f.slug,
    name: f.name,
    logoUrl: f.logo_url,
    description: f.description,
    isOwnBrand: f.is_own_brand,
    activeGames: f.juegos,
  };
}

/** CU-08 · solo lectura: ninguna consulta de este repositorio escribe en la base. */
@Injectable()
export class EditorialesRepositoryPg implements EditorialesRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async listar(filtro: FiltroEditoriales): Promise<EditorialResumen[]> {
    const r = await this.pool.query<FilaEditorial>(
      `SELECT ${COLUMNAS}
         FROM editorial_partners e
        WHERE e.is_active = true
          AND e.slug IS NOT NULL
          AND ($1::text IS NULL OR e.name ILIKE $1 ESCAPE '\\')
          AND ($2::uuid[] IS NULL OR EXISTS (
                SELECT 1 FROM products p
                  JOIN product_levels x ON x.product_id = p.id
                 WHERE p.editorial_partner_id = e.id AND p.is_active = true
                   AND x.level_id = ANY($2::uuid[])))
        ORDER BY e.is_own_brand DESC, e.name`,
      [
        filtro.q === undefined ? null : patronBusqueda(filtro.q),
        filtro.niveles.length === 0 ? null : filtro.niveles,
      ],
    );
    return r.rows.map(aResumen);
  }

  async obtenerPorSlug(slug: string): Promise<EditorialDetalle | null> {
    const r = await this.pool.query<FilaEditorial>(
      `SELECT ${COLUMNAS} FROM editorial_partners e WHERE e.slug = $1 AND e.is_active = true`,
      [slug],
    );
    const fila = r.rows[0];
    return fila ? aResumen(fila) : null;
  }
}
