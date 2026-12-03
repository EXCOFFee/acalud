import type { PoolClient } from 'pg';
import type { CicloFacturacion } from '../../domain/ports/cotizaciones.repository';
import type {
  CondicionesPresupuesto,
  DetalleCotizacion,
  DisponibilidadJuego,
  EstadoCotizacion,
  FiltroBandeja,
  FilaBandeja,
  PresupuestosRepository,
} from '../../domain/ports/presupuestos.repository';

/** `valid_until` es `date`: se devuelve como texto YYYY-MM-DD para no correrlo por zona horaria. */
const FECHA = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;

export class PresupuestosRepositoryPg implements PresupuestosRepository {
  constructor(private readonly client: PoolClient) {}

  async listar(f: FiltroBandeja): Promise<{ filas: FilaBandeja[]; total: number }> {
    // Paso 3: filtrable por estado, institución y fecha; las 'requested' primero (destacadas).
    const r = await this.client.query<{
      id: string;
      quote_number: string;
      legal_name: string;
      status: EstadoCotizacion;
      created_at: Date;
      billing_cycle: CicloFacturacion;
      juegos: number;
      custom_price: string | null;
      valid_until: string | null;
      total: string;
    }>(
      `SELECT q.id, q.quote_number, i.legal_name, q.status, q.created_at, q.billing_cycle,
              (SELECT count(*)::int FROM b2b_quote_items it WHERE it.quote_id = q.id) AS juegos,
              q.custom_price, ${FECHA('q.valid_until')} AS valid_until,
              count(*) OVER () AS total
         FROM b2b_quotes q JOIN institutions i ON i.id = q.institution_id
        WHERE ($1::varchar IS NULL OR q.status = $1)
          AND ($2::text IS NULL OR i.legal_name ILIKE '%' || $2 || '%')
          AND ($3::date IS NULL OR q.created_at >= $3::date)
          AND ($4::date IS NULL OR q.created_at < $4::date + 1)
        ORDER BY (q.status = 'requested') DESC, q.created_at DESC
        LIMIT $5 OFFSET $6`,
      [f.estado, f.institucion, f.desde, f.hasta, f.tamanio, (f.pagina - 1) * f.tamanio],
    );
    return {
      total: Number(r.rows[0]?.total ?? 0),
      filas: r.rows.map((x) => ({
        id: x.id,
        numero: Number(x.quote_number),
        institucion: x.legal_name,
        estado: x.status,
        solicitadaEn: x.created_at,
        ciclo: x.billing_cycle,
        juegos: x.juegos,
        precio: x.custom_price === null ? null : Number(x.custom_price),
        validaHasta: x.valid_until,
      })),
    };
  }

  async detalle(cotizacionId: string): Promise<DetalleCotizacion | null> {
    const r = await this.client.query<{
      id: string;
      quote_number: string;
      status: EstadoCotizacion;
      created_at: Date;
      updated_at: Date;
      billing_cycle: CicloFacturacion;
      custom_workshops_qty: number;
      custom_price: string | null;
      valid_until: string | null;
      admin_notes: string | null;
      pdf_url: string | null;
      institution_id: string;
      legal_name: string;
      tax_id: string;
      management_type: 'estatal' | 'privada' | null;
      domicilio: string | null;
      email: string;
      billing_entity_name: string | null;
      niveles: string[];
      encargado_nombre: string | null;
      encargado_email: string | null;
      paquete_id: string | null;
      paquete_nombre: string | null;
      base_monthly_price: string | null;
      base_annual_price: string | null;
      included_workshops_qty: number | null;
    }>(
      `SELECT q.id, q.quote_number, q.status, q.created_at, q.updated_at, q.billing_cycle, q.custom_workshops_qty,
              q.custom_price, ${FECHA('q.valid_until')} AS valid_until, q.admin_notes, q.pdf_url,
              i.id AS institution_id, i.legal_name, i.tax_id, i.management_type, i.email, i.billing_entity_name,
              NULLIF(concat_ws(', ', NULLIF(concat_ws(' ', i.street, i.number), ''), i.city, i.province,
                               CASE WHEN i.postal_code IS NOT NULL THEN 'CP ' || i.postal_code END), '') AS domicilio,
              ARRAY(SELECT l.name FROM institution_levels il JOIN levels l ON l.id = il.level_id
                     WHERE il.institution_id = i.id ORDER BY l.display_order) AS niveles,
              u.full_name AS encargado_nombre, COALESCE(u.email, m.invited_email) AS encargado_email,
              lp.id AS paquete_id, lp.name AS paquete_nombre, lp.base_monthly_price, lp.base_annual_price,
              lp.included_workshops_qty
         FROM b2b_quotes q
         JOIN institutions i ON i.id = q.institution_id
         LEFT JOIN institution_members m ON m.id = q.requested_by_member_id
         LEFT JOIN users u ON u.id = m.user_id
         LEFT JOIN ludoteca_packages lp ON lp.id = q.base_package_id
        WHERE q.id = $1`,
      [cotizacionId],
    );
    const q = r.rows[0];
    if (q === undefined) return null;

    const items = await this.client.query<{
      product_id: string;
      name: string;
      sku: string | null;
      quantity: number;
      is_active: boolean;
      disponibles: number;
      stock: number;
    }>(
      `SELECT it.product_id, p.name, p.sku, it.quantity, p.is_active, p.stock,
              (SELECT count(*)::int FROM physical_copies pc
                WHERE pc.product_id = p.id AND pc.location_status = 'warehouse' AND pc.condition_status = 'intact') AS disponibles
         FROM b2b_quote_items it JOIN products p ON p.id = it.product_id
        WHERE it.quote_id = $1
        ORDER BY lower(p.name)`,
      [cotizacionId],
    );

    return {
      id: q.id,
      numero: Number(q.quote_number),
      estado: q.status,
      solicitadaEn: q.created_at,
      actualizadaEn: q.updated_at,
      institucion: {
        id: q.institution_id,
        razonSocial: q.legal_name,
        cuit: q.tax_id,
        tipoGestion: q.management_type,
        niveles: q.niveles,
        domicilio: q.domicilio,
        email: q.email,
        entidadFacturacion: q.billing_entity_name,
      },
      encargado: { nombre: q.encargado_nombre, email: q.encargado_email },
      paqueteBase:
        q.paquete_id === null
          ? null
          : {
              id: q.paquete_id,
              nombre: q.paquete_nombre!,
              precioMensual: Number(q.base_monthly_price),
              precioAnual: Number(q.base_annual_price),
              jornadasIncluidas: q.included_workshops_qty!,
            },
      ciclo: q.billing_cycle,
      jornadas: q.custom_workshops_qty,
      precio: q.custom_price === null ? null : Number(q.custom_price),
      validaHasta: q.valid_until,
      notas: q.admin_notes,
      tienePdf: q.pdf_url !== null,
      items: items.rows.map((x) => ({
        productoId: x.product_id,
        titulo: x.name,
        sku: x.sku,
        cantidad: x.quantity,
        activo: x.is_active,
        disponiblesDeposito: x.disponibles,
        stockMinorista: x.stock,
      })),
    };
  }

  async bloquear(cotizacionId: string): Promise<{ estado: EstadoCotizacion } | null> {
    // RNF-03: si el Encargado está aprobando en CU-18 al mismo tiempo, uno espera al otro.
    const r = await this.client.query<{ status: EstadoCotizacion }>(
      `SELECT status FROM b2b_quotes WHERE id = $1 FOR UPDATE`,
      [cotizacionId],
    );
    return r.rows[0] ? { estado: r.rows[0].status } : null;
  }

  async hoy(): Promise<string> {
    const r = await this.client.query<{ hoy: string }>(
      `SELECT to_char((now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, 'YYYY-MM-DD') AS hoy`,
    );
    return r.rows[0]!.hoy;
  }

  async disponibilidad(productoIds: string[]): Promise<DisponibilidadJuego[]> {
    const r = await this.client.query<{ id: string; name: string; disponibles: number }>(
      `SELECT p.id, p.name,
              (SELECT count(*)::int FROM physical_copies pc
                WHERE pc.product_id = p.id AND pc.location_status = 'warehouse' AND pc.condition_status = 'intact') AS disponibles
         FROM products p WHERE p.id = ANY($1::uuid[])`,
      [productoIds],
    );
    return r.rows.map((x) => ({ productoId: x.id, titulo: x.name, disponibles: x.disponibles }));
  }

  async guardarEmision(cotizacionId: string, c: CondicionesPresupuesto, pdfPath: string): Promise<void> {
    // Paso 11: los ítems quitados se borran y los definitivos se insertan o actualizan (sin duplicados:
    // uq_quote_product). Después, la cabecera pasa a 'sent' (ck_quote_sent_has_price).
    await this.client.query(
      `DELETE FROM b2b_quote_items WHERE quote_id = $1 AND NOT (product_id = ANY($2::uuid[]))`,
      [cotizacionId, c.items.map((i) => i.productoId)],
    );
    await this.client.query(
      `INSERT INTO b2b_quote_items (quote_id, product_id, quantity)
       SELECT $1, x.producto, x.cantidad FROM unnest($2::uuid[], $3::int[]) AS x(producto, cantidad)
       ON CONFLICT (quote_id, product_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [cotizacionId, c.items.map((i) => i.productoId), c.items.map((i) => i.cantidad)],
    );
    await this.client.query(
      `UPDATE b2b_quotes
          SET billing_cycle = $2, custom_workshops_qty = $3, custom_price = $4, valid_until = $5,
              admin_notes = $6, pdf_url = $7, status = 'sent', updated_at = now()
        WHERE id = $1`,
      [cotizacionId, c.ciclo, c.jornadas, c.precio, c.validaHasta, c.notas, pdfPath],
    );
  }

  async usuarioEncargado(cotizacionId: string): Promise<string | null> {
    const r = await this.client.query<{ user_id: string | null }>(
      `SELECT m.user_id FROM b2b_quotes q JOIN institution_members m ON m.id = q.requested_by_member_id WHERE q.id = $1`,
      [cotizacionId],
    );
    return r.rows[0]?.user_id ?? null;
  }

  async rechazar(cotizacionId: string, motivo: string): Promise<void> {
    await this.client.query(
      `UPDATE b2b_quotes SET status = 'rejected', admin_notes = $2, updated_at = now() WHERE id = $1`,
      [cotizacionId, motivo],
    );
  }

  async duplicar(cotizacionId: string): Promise<{ id: string; numero: number }> {
    // Precio, vigencia, notas y PDF NO se copian: la nueva arranca como solicitud a re-cotizar.
    const r = await this.client.query<{ id: string; quote_number: string }>(
      `INSERT INTO b2b_quotes (institution_id, requested_by_member_id, base_package_id, billing_cycle, custom_workshops_qty, status)
       SELECT institution_id, requested_by_member_id, base_package_id, billing_cycle, custom_workshops_qty, 'requested'
         FROM b2b_quotes WHERE id = $1
       RETURNING id, quote_number`,
      [cotizacionId],
    );
    const { id, quote_number } = r.rows[0]!;
    await this.client.query(
      `INSERT INTO b2b_quote_items (quote_id, product_id, quantity)
       SELECT $2, product_id, quantity FROM b2b_quote_items WHERE quote_id = $1`,
      [cotizacionId, id],
    );
    return { id, numero: Number(quote_number) };
  }

  async pdf(cotizacionId: string): Promise<{ institucionId: string; ruta: string | null; numero: number } | null> {
    const r = await this.client.query<{ institution_id: string; pdf_url: string | null; quote_number: string }>(
      `SELECT institution_id, pdf_url, quote_number FROM b2b_quotes WHERE id = $1`,
      [cotizacionId],
    );
    const f = r.rows[0];
    return f ? { institucionId: f.institution_id, ruta: f.pdf_url, numero: Number(f.quote_number) } : null;
  }
}
