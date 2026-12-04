import type { PoolClient } from 'pg';
import type {
  CompraDetalle,
  CompraFila,
  CondicionCopia,
  CopiaFila,
  EstadoCompra,
  FiltroCompras,
  FiltroFlota,
  InventarioAdminRepository,
  StockSegregado,
  UbicacionCopia,
} from '../../domain/ports/inventario-admin.repository';

const FECHA = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;

interface FilaCompraPg {
  id: string;
  purchase_number: string;
  editorial: string;
  purchase_date: string;
  invoice_number: string | null;
  status: EstadoCompra;
  total_cost: string;
  unidades: number;
}

const aCompraFila = (f: FilaCompraPg): CompraFila => ({
  id: f.id,
  numero: Number(f.purchase_number),
  editorial: f.editorial,
  fecha: f.purchase_date,
  factura: f.invoice_number,
  estado: f.status,
  total: Number(f.total_cost),
  unidades: f.unidades,
});

const COLUMNAS_COMPRA = `sp.id, sp.purchase_number, ep.name AS editorial, ${FECHA('sp.purchase_date')} AS purchase_date,
       sp.invoice_number, sp.status, sp.total_cost,
       (SELECT COALESCE(sum(i.qty_total), 0)::int FROM supplier_purchase_items i WHERE i.supplier_purchase_id = sp.id) AS unidades`;

export class InventarioAdminRepositoryPg implements InventarioAdminRepository {
  constructor(private readonly client: PoolClient) {}

  async listarCompras(f: FiltroCompras): Promise<{ filas: CompraFila[]; total: number }> {
    // Paso 3, pestaña "Compras a Editoriales / Lotes": filtrable por editorial, estado y fecha.
    const r = await this.client.query<FilaCompraPg & { total: string }>(
      `SELECT ${COLUMNAS_COMPRA}, count(*) OVER () AS total
         FROM supplier_purchases sp JOIN editorial_partners ep ON ep.id = sp.editorial_partner_id
        WHERE ($1::uuid IS NULL OR sp.editorial_partner_id = $1)
          AND ($2::varchar IS NULL OR sp.status = $2)
          AND ($3::date IS NULL OR sp.purchase_date >= $3)
          AND ($4::date IS NULL OR sp.purchase_date <= $4)
        ORDER BY (sp.status = 'ordered') DESC, sp.purchase_date DESC, sp.purchase_number DESC
        LIMIT $5 OFFSET $6`,
      [f.editorialId, f.estado, f.desde, f.hasta, f.tamanio, (f.pagina - 1) * f.tamanio],
    );
    return { total: Number(r.rows[0]?.total ?? 0), filas: r.rows.map(aCompraFila) };
  }

  async detalleCompra(id: string): Promise<CompraDetalle | null> {
    const r = await this.client.query<FilaCompraPg & { editorial_partner_id: string; is_own_brand: boolean; notes: string | null; registrada_por: string | null }>(
      `SELECT ${COLUMNAS_COMPRA}, sp.editorial_partner_id, ep.is_own_brand, sp.notes,
              COALESCE(u.full_name, u.email) AS registrada_por
         FROM supplier_purchases sp
         JOIN editorial_partners ep ON ep.id = sp.editorial_partner_id
         LEFT JOIN users u ON u.id = sp.recorded_by_user_id
        WHERE sp.id = $1`,
      [id],
    );
    const c = r.rows[0];
    if (c === undefined) return null;
    const items = await this.client.query<{
      product_id: string;
      name: string;
      sku: string | null;
      qty_total: number;
      qty_allocated_retail: number;
      qty_allocated_comodato: number;
      unit_cost: string;
      line_cost: string;
    }>(
      `SELECT i.product_id, p.name, p.sku, i.qty_total, i.qty_allocated_retail, i.qty_allocated_comodato, i.unit_cost, i.line_cost
         FROM supplier_purchase_items i JOIN products p ON p.id = i.product_id
        WHERE i.supplier_purchase_id = $1
        ORDER BY lower(p.name)`,
      [id],
    );
    const codigos = await this.client.query<{ product_id: string; asset_code: string }>(
      `SELECT pc.product_id, pc.asset_code
         FROM physical_copies pc JOIN supplier_purchase_items i ON i.id = pc.supplier_purchase_item_id
        WHERE i.supplier_purchase_id = $1
        ORDER BY pc.asset_code`,
      [id],
    );
    return {
      ...aCompraFila(c),
      editorialId: c.editorial_partner_id,
      marcaPropia: c.is_own_brand,
      notas: c.notes,
      registradaPor: c.registrada_por,
      items: items.rows.map((i) => ({
        productoId: i.product_id,
        titulo: i.name,
        sku: i.sku,
        cantidad: i.qty_total,
        retail: i.qty_allocated_retail,
        comodato: i.qty_allocated_comodato,
        costoUnitario: Number(i.unit_cost),
        subtotal: Number(i.line_cost),
      })),
      codigos: codigos.rows.map((x) => ({ productoId: x.product_id, codigo: x.asset_code })),
    };
  }

  async stockSegregado(f: { q: string | null; editorialId: string | null }): Promise<StockSegregado[]> {
    // Las bajas (retired) no cuentan en ninguna columna de flota.
    const r = await this.client.query<{
      id: string;
      name: string;
      sku: string | null;
      editorial: string | null;
      stock: number;
      deposito: number;
      escuelas: number;
      mantenimiento: number;
      retiro: number;
    }>(
      `SELECT p.id, p.name, p.sku, ep.name AS editorial, p.stock,
              count(pc.id) FILTER (WHERE pc.location_status = 'warehouse' AND pc.condition_status <> 'retired')::int AS deposito,
              count(pc.id) FILTER (WHERE pc.location_status IN ('assigned_to_school', 'on_loan'))::int AS escuelas,
              count(pc.id) FILTER (WHERE pc.location_status = 'in_maintenance' AND pc.condition_status <> 'retired')::int AS mantenimiento,
              count(pc.id) FILTER (WHERE pc.location_status = 'pending_retrieval')::int AS retiro
         FROM products p
         LEFT JOIN editorial_partners ep ON ep.id = p.editorial_partner_id
         LEFT JOIN physical_copies pc ON pc.product_id = p.id
        WHERE p.is_active
          AND ($1::text IS NULL OR p.name ILIKE '%' || $1 || '%' OR p.sku ILIKE '%' || $1 || '%')
          AND ($2::uuid IS NULL OR p.editorial_partner_id = $2)
        GROUP BY p.id, ep.name
        ORDER BY lower(p.name)`,
      [f.q, f.editorialId],
    );
    return r.rows.map((x) => ({
      productoId: x.id,
      titulo: x.name,
      sku: x.sku,
      editorial: x.editorial,
      stockB2C: x.stock,
      enDeposito: x.deposito,
      enEscuelas: x.escuelas,
      enMantenimiento: x.mantenimiento,
      retiroPendiente: x.retiro,
    }));
  }

  async flota(f: FiltroFlota): Promise<{ filas: CopiaFila[]; total: number }> {
    const r = await this.client.query<{
      id: string;
      asset_code: string;
      product_id: string;
      name: string;
      condition_status: CondicionCopia;
      location_status: UbicacionCopia;
      acquired_at: string;
      escuela: string | null;
      sin_prestamos: boolean;
      total: string;
    }>(
      `SELECT pc.id, pc.asset_code, pc.product_id, p.name, pc.condition_status, pc.location_status,
              ${FECHA('pc.acquired_at')} AS acquired_at, i.legal_name AS escuela,
              NOT EXISTS (SELECT 1 FROM physical_loans l WHERE l.physical_copy_id = pc.id) AS sin_prestamos,
              count(*) OVER () AS total
         FROM physical_copies pc
         JOIN products p ON p.id = pc.product_id
         LEFT JOIN subscriptions s ON s.id = pc.current_subscription_id
         LEFT JOIN institutions i ON i.id = s.institution_id
        WHERE ($1::text IS NULL OR pc.asset_code ILIKE '%' || $1 || '%' OR p.name ILIKE '%' || $1 || '%')
          AND ($2::varchar IS NULL OR pc.condition_status = $2)
          AND ($3::varchar IS NULL OR pc.location_status = $3)
        ORDER BY pc.asset_code
        LIMIT $4 OFFSET $5`,
      [f.q, f.condicion, f.ubicacion, f.tamanio, (f.pagina - 1) * f.tamanio],
    );
    return {
      total: Number(r.rows[0]?.total ?? 0),
      filas: r.rows.map((x) => ({
        id: x.id,
        codigo: x.asset_code,
        productoId: x.product_id,
        titulo: x.name,
        condicion: x.condition_status,
        ubicacion: x.location_status,
        adquiridaEn: x.acquired_at,
        escuela: x.escuela,
        sinPrestamos: x.sin_prestamos,
      })),
    };
  }
}
