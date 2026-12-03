import type { PoolClient } from 'pg';
import type {
  CicloFacturacion,
  CotizacionesRepository,
  DatosAdministrativos,
  JuegoCotizable,
  PaqueteOfrecido,
  SolicitudEnCurso,
} from '../../domain/ports/cotizaciones.repository';

export class CotizacionesRepositoryPg implements CotizacionesRepository {
  constructor(private readonly client: PoolClient) {}

  async nivelesDeInstitucion(institucionId: string): Promise<string[]> {
    const r = await this.client.query<{ level_id: string }>(
      `SELECT level_id FROM institution_levels WHERE institution_id = $1`,
      [institucionId],
    );
    return r.rows.map((f) => f.level_id);
  }

  async paquetesCompatibles(institucionId: string): Promise<PaqueteOfrecido[]> {
    // Paso 3: paquetes activos cuyo nivel objetivo es uno de los de la escuela. Solo juegos activos.
    const r = await this.client.query<{
      id: string;
      name: string;
      description: string;
      nivel: string;
      base_monthly_price: string;
      base_annual_price: string;
      included_workshops_qty: number;
      items: { producto_id: string; titulo: string; cantidad: number }[] | null;
    }>(
      `SELECT lp.id, lp.name, lp.description, l.name AS nivel, lp.base_monthly_price, lp.base_annual_price,
              lp.included_workshops_qty,
              (SELECT json_agg(json_build_object('producto_id', p.id, 'titulo', p.name, 'cantidad', i.quantity) ORDER BY p.name)
                 FROM ludoteca_package_items i JOIN products p ON p.id = i.product_id
                WHERE i.package_id = lp.id AND p.is_active) AS items
         FROM ludoteca_packages lp JOIN levels l ON l.id = lp.target_level_id
        WHERE lp.is_active
          AND lp.target_level_id IN (SELECT level_id FROM institution_levels WHERE institution_id = $1)
        ORDER BY l.display_order, lower(lp.name)`,
      [institucionId],
    );
    return r.rows.map((f) => ({
      id: f.id,
      nombre: f.name,
      descripcion: f.description,
      nivelNombre: f.nivel,
      precioMensual: Number(f.base_monthly_price),
      precioAnual: Number(f.base_annual_price),
      jornadasIncluidas: f.included_workshops_qty,
      items: (f.items ?? []).map((i) => ({ productoId: i.producto_id, titulo: i.titulo, cantidad: i.cantidad })),
    }));
  }

  async catalogoCompatible(institucionId: string): Promise<JuegoCotizable[]> {
    // A2: catálogo curado filtrado por los niveles B2B de la escuela. RN-01: sin price ni stock.
    const r = await this.client.query<{ id: string; name: string; editorial: string | null; niveles: string[]; image_url: string | null }>(
      `SELECT p.id, p.name, e.name AS editorial, p.image_url,
              ARRAY(SELECT l.name FROM product_levels pl JOIN levels l ON l.id = pl.level_id
                     WHERE pl.product_id = p.id ORDER BY l.display_order) AS niveles
         FROM products p LEFT JOIN editorial_partners e ON e.id = p.editorial_partner_id
        WHERE p.is_active
          AND EXISTS (SELECT 1 FROM product_levels pl
                       WHERE pl.product_id = p.id
                         AND pl.level_id IN (SELECT level_id FROM institution_levels WHERE institution_id = $1))
        ORDER BY lower(p.name)`,
      [institucionId],
    );
    return r.rows.map((f) => ({ id: f.id, titulo: f.name, editorial: f.editorial, niveles: f.niveles, imagenUrl: f.image_url }));
  }

  async datosAdministrativos(institucionId: string): Promise<DatosAdministrativos> {
    const r = await this.client.query<{ legal_name: string; tax_id: string; billing_entity_name: string | null }>(
      `SELECT legal_name, tax_id, billing_entity_name FROM institutions WHERE id = $1`,
      [institucionId],
    );
    const f = r.rows[0]!;
    return { razonSocial: f.legal_name, cuit: f.tax_id, entidadFacturacion: f.billing_entity_name };
  }

  async solicitudEnCurso(institucionId: string): Promise<SolicitudEnCurso | null> {
    const q = await this.client.query<{ quote_number: string }>(
      `SELECT quote_number FROM b2b_quotes
        WHERE institution_id = $1 AND status IN ('requested', 'sent')
        ORDER BY created_at DESC LIMIT 1`,
      [institucionId],
    );
    if (q.rows[0]) return { numero: Number(q.rows[0].quote_number) };
    const s = await this.client.query(
      `SELECT 1 FROM subscriptions WHERE institution_id = $1 AND status = 'active' LIMIT 1`,
      [institucionId],
    );
    return (s.rowCount ?? 0) > 0 ? { numero: null } : null;
  }

  async paqueteCompatible(institucionId: string, paqueteId: string): Promise<boolean> {
    const r = await this.client.query(
      `SELECT 1 FROM ludoteca_packages
        WHERE id = $2 AND is_active
          AND target_level_id IN (SELECT level_id FROM institution_levels WHERE institution_id = $1)`,
      [institucionId, paqueteId],
    );
    return (r.rowCount ?? 0) > 0;
  }

  async revisarJuegos(ids: string[]): Promise<{ inactivos: string[]; inexistentes: number }> {
    const r = await this.client.query<{ name: string; is_active: boolean }>(
      `SELECT name, is_active FROM products WHERE id = ANY($1::uuid[])`,
      [ids],
    );
    return {
      inactivos: r.rows.filter((f) => !f.is_active).map((f) => f.name),
      inexistentes: ids.length - r.rows.length,
    };
  }

  async crear(datos: {
    institucionId: string;
    miembroId: string;
    paqueteId: string | null;
    ciclo: CicloFacturacion;
    jornadas: number;
    items: { productoId: string; cantidad: number }[];
  }): Promise<{ id: string; numero: number }> {
    // Paso 9: status requested; custom_price y valid_until quedan NULL (los fija CU-33).
    const r = await this.client.query<{ id: string; quote_number: string }>(
      `INSERT INTO b2b_quotes (institution_id, requested_by_member_id, base_package_id, billing_cycle, custom_workshops_qty, status)
       VALUES ($1, $2, $3, $4, $5, 'requested')
       RETURNING id, quote_number`,
      [datos.institucionId, datos.miembroId, datos.paqueteId, datos.ciclo, datos.jornadas],
    );
    const { id, quote_number } = r.rows[0]!;
    await this.client.query(
      `INSERT INTO b2b_quote_items (quote_id, product_id, quantity)
       SELECT $1, x.producto, x.cantidad FROM unnest($2::uuid[], $3::int[]) AS x(producto, cantidad)`,
      [id, datos.items.map((i) => i.productoId), datos.items.map((i) => i.cantidad)],
    );
    return { id, numero: Number(quote_number) };
  }

  async administradores(): Promise<string[]> {
    const r = await this.client.query<{ id: string }>(`SELECT id FROM users WHERE role = 'admin'`);
    return r.rows.map((f) => f.id);
  }
}
