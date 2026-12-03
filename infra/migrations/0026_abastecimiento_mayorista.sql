-- ════════════════════════════════════════════════════════════════════════════
--  0026 · Compras mayoristas a editoriales e inventario segregado       (v2: CU-31, CU-36; RN-10)
-- ════════════════════════════════════════════════════════════════════════════
-- Fase 2 v2, estrategia aditiva (ver 0022). Tablas nuevas, copiadas del esquema v2 con:
--   · id uuid (ver 0022) e índices en todas las FK (v2 no los declara).
--   · RN-10: qty_allocated_retail + qty_allocated_comodato = qty_total, exigido por CHECK.
--   · line_cost calculado por la base (columna generada): nadie puede guardar un costo de línea
--     inconsistente, y CU-36 calcula el margen real sobre este valor (RN-36.2).
-- La producción propia entra por el mismo flujo, con la editorial is_own_brand (RN-31.1).

CREATE TABLE supplier_purchases (
  id                   uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  editorial_partner_id uuid          NOT NULL REFERENCES editorial_partners(id) ON DELETE RESTRICT,
  recorded_by_user_id  uuid          NOT NULL REFERENCES users(id)              ON DELETE RESTRICT,
  invoice_number       varchar(80),
  purchase_date        date          NOT NULL DEFAULT CURRENT_DATE,
  total_cost           numeric(12,2) NOT NULL CHECK (total_cost >= 0),
  status               varchar(20)   NOT NULL DEFAULT 'ordered'
                       CHECK (status IN ('ordered', 'received', 'cancelled')),
  notes                text,
  created_at           timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX idx_supplier_purchases_editorial ON supplier_purchases (editorial_partner_id, purchase_date DESC);
CREATE INDEX idx_supplier_purchases_recorded_by ON supplier_purchases (recorded_by_user_id);

CREATE TABLE supplier_purchase_items (
  id                     uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_purchase_id   uuid          NOT NULL REFERENCES supplier_purchases(id) ON DELETE CASCADE,
  product_id             uuid          NOT NULL REFERENCES products(id)           ON DELETE RESTRICT,
  qty_total              integer       NOT NULL CHECK (qty_total > 0),
  qty_allocated_retail   integer       NOT NULL DEFAULT 0 CHECK (qty_allocated_retail >= 0),
  qty_allocated_comodato integer       NOT NULL DEFAULT 0 CHECK (qty_allocated_comodato >= 0),
  unit_cost              numeric(12,2) NOT NULL CHECK (unit_cost >= 0),
  line_cost              numeric(12,2) GENERATED ALWAYS AS (qty_total * unit_cost) STORED,
  CONSTRAINT uq_supplier_purchase_product UNIQUE (supplier_purchase_id, product_id),
  -- RN-10: asignación exacta del lote entre stock B2C y flota en comodato.
  CONSTRAINT ck_purchase_allocation_exact
    CHECK (qty_allocated_retail + qty_allocated_comodato = qty_total)
);
CREATE INDEX idx_supplier_purchase_items_product ON supplier_purchase_items (product_id);

ALTER TABLE supplier_purchases      ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_purchase_items ENABLE ROW LEVEL SECURITY;
