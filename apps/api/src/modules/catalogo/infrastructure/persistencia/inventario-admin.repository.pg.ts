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
  ItemCompra,
  ItemParaRecibir,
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

  async editorial(id: string): Promise<{ nombre: string; activa: boolean; marcaPropia: boolean } | null> {
    const r = await this.client.query<{ name: string; is_active: boolean; is_own_brand: boolean }>(
      `SELECT name, is_active, is_own_brand FROM editorial_partners WHERE id = $1`,
      [id],
    );
    const f = r.rows[0];
    return f ? { nombre: f.name, activa: f.is_active, marcaPropia: f.is_own_brand } : null;
  }

  async productos(ids: string[]): Promise<{ id: string; titulo: string; sku: string | null; editorialId: string | null }[]> {
    const r = await this.client.query<{ id: string; name: string; sku: string | null; editorial_partner_id: string | null }>(
      `SELECT id, name, sku, editorial_partner_id FROM products WHERE id = ANY($1::uuid[])`,
      [ids],
    );
    return r.rows.map((f) => ({ id: f.id, titulo: f.name, sku: f.sku, editorialId: f.editorial_partner_id }));
  }

  async crearCompra(c: { editorialId: string; adminId: string; factura: string | null; fecha: string | null; notas: string | null }): Promise<{ id: string; numero: number }> {
    const r = await this.client.query<{ id: string; purchase_number: string }>(
      `INSERT INTO supplier_purchases (editorial_partner_id, recorded_by_user_id, invoice_number, purchase_date, notes, total_cost, status)
       VALUES ($1, $2, $3, COALESCE($4::date, (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date), $5, 0, 'ordered')
       RETURNING id, purchase_number`,
      [c.editorialId, c.adminId, c.factura, c.fecha, c.notas],
    );
    return { id: r.rows[0]!.id, numero: Number(r.rows[0]!.purchase_number) };
  }

  async guardarItems(compraId: string, items: ItemCompra[]): Promise<void> {
    await this.client.query(`DELETE FROM supplier_purchase_items WHERE supplier_purchase_id = $1`, [compraId]);
    // line_cost lo calcula la base (columna generada); RN-10 lo exige ck_purchase_allocation_exact.
    await this.client.query(
      `INSERT INTO supplier_purchase_items (supplier_purchase_id, product_id, qty_total, qty_allocated_retail, qty_allocated_comodato, unit_cost)
       SELECT $1, x.p, x.t, x.r, x.c, x.u
         FROM unnest($2::uuid[], $3::int[], $4::int[], $5::int[], $6::numeric[]) AS x(p, t, r, c, u)`,
      [
        compraId,
        items.map((i) => i.productoId),
        items.map((i) => i.cantidad),
        items.map((i) => i.retail),
        items.map((i) => i.comodato),
        items.map((i) => i.costoUnitario),
      ],
    );
    await this.recalcularTotal(compraId);
  }

  private async recalcularTotal(compraId: string): Promise<void> {
    await this.client.query(
      `UPDATE supplier_purchases
          SET total_cost = (SELECT COALESCE(sum(line_cost), 0) FROM supplier_purchase_items WHERE supplier_purchase_id = $1)
        WHERE id = $1`,
      [compraId],
    );
  }

  async bloquearCompra(id: string): Promise<{ estado: EstadoCompra; numero: number; editorialId: string } | null> {
    const r = await this.client.query<{ status: EstadoCompra; purchase_number: string; editorial_partner_id: string }>(
      `SELECT status, purchase_number, editorial_partner_id FROM supplier_purchases WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const f = r.rows[0];
    return f ? { estado: f.status, numero: Number(f.purchase_number), editorialId: f.editorial_partner_id } : null;
  }

  async itemsParaRecibir(compraId: string): Promise<ItemParaRecibir[]> {
    const r = await this.client.query<{
      id: string;
      product_id: string;
      name: string;
      sku: string | null;
      qty_allocated_retail: number;
      qty_allocated_comodato: number;
    }>(
      `SELECT i.id, i.product_id, p.name, p.sku, i.qty_allocated_retail, i.qty_allocated_comodato
         FROM supplier_purchase_items i JOIN products p ON p.id = i.product_id
        WHERE i.supplier_purchase_id = $1
        ORDER BY i.product_id`,
      [compraId],
    );
    return r.rows.map((f) => ({
      itemId: f.id,
      productoId: f.product_id,
      titulo: f.name,
      sku: f.sku,
      retail: f.qty_allocated_retail,
      comodato: f.qty_allocated_comodato,
    }));
  }

  async ajustarDistribucion(compraId: string, productoId: string, retail: number, comodato: number): Promise<void> {
    await this.client.query(
      `UPDATE supplier_purchase_items SET qty_allocated_retail = $3, qty_allocated_comodato = $4
        WHERE supplier_purchase_id = $1 AND product_id = $2`,
      [compraId, productoId, retail, comodato],
    );
  }

  async marcarRecibida(compraId: string): Promise<void> {
    await this.recalcularTotal(compraId);
    await this.client.query(`UPDATE supplier_purchases SET status = 'received' WHERE id = $1`, [compraId]);
  }

  async cancelar(compraId: string): Promise<void> {
    await this.client.query(`UPDATE supplier_purchases SET status = 'cancelled' WHERE id = $1`, [compraId]);
  }

  async bloquearProductos(ids: string[]): Promise<void> {
    await this.client.query(`SELECT id FROM products WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [ids]);
  }

  async sumarStock(productoId: string, cantidad: number, tipo: 'restock' | 'reallocation', referencia: string): Promise<void> {
    await this.client.query(`UPDATE products SET stock = stock + $2 WHERE id = $1`, [productoId, cantidad]);
    await this.client.query(
      `INSERT INTO stock_movements (product_id, movement_type, quantity, reference) VALUES ($1, $2::stock_movement_type, $3, $4)`,
      [productoId, tipo, cantidad, referencia],
    );
  }

  async generarCopias(c: { productoId: string; sku: string; itemId: string | null; cantidad: number }): Promise<string[]> {
    // El juego ya está bloqueado (bloquearProductos): dos recepciones del mismo juego no pueden
    // calcular el mismo número. asset_code UNIQUE es la red de seguridad final.
    const prefijo = `ACA-${c.sku}-`;
    const r = await this.client.query<{ asset_code: string }>(
      `WITH base AS (
         SELECT COALESCE(max(substring(asset_code FROM length($1) + 1)::int), 0) AS n
           FROM physical_copies
          WHERE starts_with(asset_code, $1) AND substring(asset_code FROM length($1) + 1) ~ '^[0-9]+$'
       )
       INSERT INTO physical_copies (product_id, supplier_purchase_item_id, asset_code, condition_status, location_status, acquired_at)
       SELECT $2, $3, $1 || lpad((base.n + g)::text, 4, '0'), 'intact', 'warehouse',
              (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
         FROM base, generate_series(1, $4::int) AS g
       RETURNING asset_code`,
      [prefijo, c.productoId, c.itemId, c.cantidad],
    );
    return r.rows.map((f) => f.asset_code).sort();
  }

  async producto(id: string): Promise<{ titulo: string; sku: string | null; stock: number } | null> {
    const r = await this.client.query<{ name: string; sku: string | null; stock: number }>(`SELECT name, sku, stock FROM products WHERE id = $1`, [id]);
    const f = r.rows[0];
    return f ? { titulo: f.name, sku: f.sku, stock: f.stock } : null;
  }

  async restarStock(productoId: string, cantidad: number, referencia: string): Promise<void> {
    await this.client.query(`UPDATE products SET stock = stock - $2 WHERE id = $1`, [productoId, cantidad]);
    await this.client.query(
      `INSERT INTO stock_movements (product_id, movement_type, quantity, reference) VALUES ($1, 'reallocation', $2, $3)`,
      [productoId, -cantidad, referencia],
    );
  }

  async bloquearCopia(id: string): Promise<{
    codigo: string;
    productoId: string;
    condicion: CondicionCopia;
    ubicacion: UbicacionCopia;
    conSuscripcion: boolean;
    prestamos: number;
  } | null> {
    const r = await this.client.query<{
      asset_code: string;
      product_id: string;
      condition_status: CondicionCopia;
      location_status: UbicacionCopia;
      con_suscripcion: boolean;
    }>(
      `SELECT asset_code, product_id, condition_status, location_status, current_subscription_id IS NOT NULL AS con_suscripcion
         FROM physical_copies WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const f = r.rows[0];
    if (f === undefined) return null;
    const p = await this.client.query<{ n: number }>(`SELECT count(*)::int AS n FROM physical_loans WHERE physical_copy_id = $1`, [id]);
    return {
      codigo: f.asset_code,
      productoId: f.product_id,
      condicion: f.condition_status,
      ubicacion: f.location_status,
      conSuscripcion: f.con_suscripcion,
      prestamos: p.rows[0]!.n,
    };
  }

  async transferirARetail(copiaId: string): Promise<void> {
    await this.client.query(
      `UPDATE physical_copies SET location_status = 'transferred_to_retail', condition_status = 'retired' WHERE id = $1`,
      [copiaId],
    );
  }

  async retirar(copiaId: string): Promise<void> {
    await this.client.query(`UPDATE physical_copies SET condition_status = 'retired' WHERE id = $1`, [copiaId]);
  }
}
