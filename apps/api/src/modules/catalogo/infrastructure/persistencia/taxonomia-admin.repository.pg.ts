import type { PoolClient } from 'pg';
import { NombreTaxonomiaDuplicado } from '../../domain/errores';
import type {
  NivelTaxonomia,
  TaxonomiaAdminRepository,
  TerminoTaxonomia,
  TipoTaxonomia,
} from '../../domain/ports/taxonomia-admin.repository';

const PG_VIOLACION_UNICIDAD = '23505';

/** Tabla, puente de juegos y conteo de perfiles por tipo (nombres fijos: nunca vienen del usuario). */
const SQL: Record<TipoTaxonomia, { tabla: string; descripcion: string; juegos: string; perfiles: string }> = {
  materia: {
    tabla: 'subjects',
    descripcion: 'NULL::text',
    juegos: `SELECT p.name FROM product_subjects ps JOIN products p ON p.id = ps.product_id WHERE ps.subject_id = t.id`,
    // v2 (selección múltiple) + la columna v1 del perfil, que todavía usa el código de CU-05 v1.
    perfiles: `(SELECT count(*) FROM teacher_profile_subjects x WHERE x.subject_id = t.id)
             + (SELECT count(*) FROM teacher_profiles x WHERE x.subject_id = t.id)`,
  },
  habilidad: {
    tabla: 'soft_skills',
    descripcion: 't.description',
    juegos: `SELECT p.name FROM product_soft_skills ps JOIN products p ON p.id = ps.product_id WHERE ps.soft_skill_id = t.id`,
    perfiles: '0',
  },
};

interface Fila {
  id: string;
  name: string;
  descripcion: string | null;
  juegos: string[] | null;
  perfiles: string;
}

function select(tipo: TipoTaxonomia): string {
  const q = SQL[tipo];
  return `SELECT t.id, t.name, ${q.descripcion} AS descripcion,
                 ARRAY(${q.juegos} ORDER BY p.name) AS juegos,
                 (${q.perfiles}) AS perfiles
            FROM ${q.tabla} t`;
}

function aTermino(f: Fila): TerminoTaxonomia {
  return { id: f.id, nombre: f.name, descripcion: f.descripcion, juegos: f.juegos ?? [], perfiles: Number(f.perfiles) };
}

export class TaxonomiaAdminRepositoryPg implements TaxonomiaAdminRepository {
  constructor(private readonly client: PoolClient) {}

  async niveles(): Promise<NivelTaxonomia[]> {
    const r = await this.client.query<{ id: string; name: string; allowed_in_b2b: boolean; display_order: number }>(
      `SELECT id, name, allowed_in_b2b, display_order FROM levels ORDER BY display_order, name`,
    );
    return r.rows.map((f) => ({ id: f.id, nombre: f.name, habilitadoB2b: f.allowed_in_b2b, orden: f.display_order }));
  }

  async listar(tipo: TipoTaxonomia): Promise<TerminoTaxonomia[]> {
    const r = await this.client.query<Fila>(`${select(tipo)} ORDER BY lower(t.name)`);
    return r.rows.map(aTermino);
  }

  async buscar(tipo: TipoTaxonomia, id: string): Promise<TerminoTaxonomia | null> {
    const r = await this.client.query<Fila>(`${select(tipo)} WHERE t.id = $1`, [id]);
    return r.rows[0] ? aTermino(r.rows[0]) : null;
  }

  async crear(tipo: TipoTaxonomia, nombre: string, descripcion: string | null): Promise<string> {
    try {
      const r =
        tipo === 'materia'
          ? await this.client.query<{ id: string }>(`INSERT INTO subjects (name) VALUES ($1) RETURNING id`, [nombre])
          : await this.client.query<{ id: string }>(
              `INSERT INTO soft_skills (name, description) VALUES ($1, $2) RETURNING id`,
              [nombre, descripcion],
            );
      return r.rows[0]!.id;
    } catch (e) {
      throw this.mapearError(e);
    }
  }

  async actualizar(tipo: TipoTaxonomia, id: string, nombre: string, descripcion: string | null): Promise<void> {
    try {
      if (tipo === 'materia') await this.client.query(`UPDATE subjects SET name = $2 WHERE id = $1`, [id, nombre]);
      else await this.client.query(`UPDATE soft_skills SET name = $2, description = $3 WHERE id = $1`, [id, nombre, descripcion]);
    } catch (e) {
      throw this.mapearError(e);
    }
  }

  async eliminar(tipo: TipoTaxonomia, id: string): Promise<void> {
    await this.client.query(`DELETE FROM ${SQL[tipo].tabla} WHERE id = $1`, [id]);
  }

  private mapearError(e: unknown): unknown {
    if ((e as { code?: string }).code === PG_VIOLACION_UNICIDAD) return new NombreTaxonomiaDuplicado();
    return e;
  }
}
