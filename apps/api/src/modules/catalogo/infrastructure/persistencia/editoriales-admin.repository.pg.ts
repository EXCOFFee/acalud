import type { PoolClient } from 'pg';
import { NombreEditorialDuplicado, SlugEditorialDuplicado } from '../../domain/errores';
import type { DatosEditorial, EditorialAdmin } from '../../domain/editorial-admin';
import type { EditorialesAdminRepository } from '../../domain/ports/editoriales-admin.repository';

const PG_VIOLACION_UNICIDAD = '23505';

interface Fila {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logo_url: string | null;
  contact_email: string | null;
  wholesale_margin_pct: string | null;
  is_own_brand: boolean;
  is_active: boolean;
  productos_activos: string;
}

const SELECT = `
  SELECT e.id, e.name, e.slug, e.description, e.logo_url, e.contact_email, e.wholesale_margin_pct,
         e.is_own_brand, e.is_active,
         (SELECT count(*) FROM products p WHERE p.editorial_partner_id = e.id AND p.is_active) AS productos_activos
    FROM editorial_partners e`;

function aEditorial(f: Fila): EditorialAdmin {
  return {
    id: f.id,
    nombre: f.name,
    slug: f.slug,
    descripcion: f.description,
    logoUrl: f.logo_url,
    emailContacto: f.contact_email,
    margenMayoristaPct: f.wholesale_margin_pct === null ? null : Number(f.wholesale_margin_pct),
    marcaPropia: f.is_own_brand,
    activa: f.is_active,
    productosActivos: Number(f.productos_activos),
  };
}

export class EditorialesAdminRepositoryPg implements EditorialesAdminRepository {
  constructor(private readonly client: PoolClient) {}

  async listar(filtro: { texto?: string | undefined; activa?: boolean | undefined }): Promise<EditorialAdmin[]> {
    const valores: unknown[] = [];
    const condiciones: string[] = [];
    if (filtro.texto) {
      valores.push(`%${filtro.texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      condiciones.push(`(e.name ILIKE $${valores.length} OR e.slug ILIKE $${valores.length})`);
    }
    if (filtro.activa !== undefined) {
      valores.push(filtro.activa);
      condiciones.push(`e.is_active = $${valores.length}`);
    }
    const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
    const r = await this.client.query<Fila>(`${SELECT} ${where} ORDER BY e.is_own_brand DESC, lower(e.name)`, valores);
    return r.rows.map(aEditorial);
  }

  async buscar(id: string, bloquear = false): Promise<EditorialAdmin | null> {
    const r = await this.client.query<Fila>(`${SELECT} WHERE e.id = $1${bloquear ? ' FOR UPDATE OF e' : ''}`, [id]);
    return r.rows[0] ? aEditorial(r.rows[0]) : null;
  }

  async crear(d: DatosEditorial): Promise<string> {
    try {
      const r = await this.client.query<{ id: string }>(
        `INSERT INTO editorial_partners
           (name, slug, description, logo_url, contact_email, wholesale_margin_pct, is_own_brand, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [d.nombre, d.slug, d.descripcion, d.logoUrl, d.emailContacto, d.margenMayoristaPct, d.marcaPropia, d.activa],
      );
      return r.rows[0]!.id;
    } catch (e) {
      throw this.mapearError(e);
    }
  }

  async actualizar(id: string, d: DatosEditorial): Promise<void> {
    try {
      await this.client.query(
        `UPDATE editorial_partners
            SET name = $2, slug = $3, description = $4, logo_url = $5, contact_email = $6,
                wholesale_margin_pct = $7, is_own_brand = $8, is_active = $9
          WHERE id = $1`,
        [id, d.nombre, d.slug, d.descripcion, d.logoUrl, d.emailContacto, d.margenMayoristaPct, d.marcaPropia, d.activa],
      );
    } catch (e) {
      throw this.mapearError(e);
    }
  }

  private mapearError(e: unknown): unknown {
    const err = e as { code?: string; constraint?: string };
    if (err.code === PG_VIOLACION_UNICIDAD) {
      if (err.constraint === 'uq_editorial_partners_name') return new NombreEditorialDuplicado();
      if (err.constraint === 'uq_editorial_partners_slug') return new SlugEditorialDuplicado();
    }
    return e;
  }
}
