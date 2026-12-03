-- ════════════════════════════════════════════════════════════════════════════
--  0031 · Órdenes B2C v2: estado 'preparing' y pago por transferencia
--         (v2: CU-12, CU-13 A3, CU-32; RN-12.3, RN-13.4, RN-32.1)
-- ════════════════════════════════════════════════════════════════════════════
-- Fase 2 v2, estrategia aditiva (ver 0022).
--   · order_status suma 'preparing' (pending → paid → preparing → shipped → delivered, RN-32.1).
--     ADD VALUE corre dentro de la transacción del migrador (PG ≥ 12) porque el valor nuevo no
--     se usa en esta misma migración.
--   · payment_method: v1 solo cobraba con Mercado Pago, por eso las órdenes existentes quedan
--     'mercado_pago' (DEFAULT). v2 suma 'bank_transfer' con comprobante (CU-12, CU-13 A3).
--   · Pendiente para la unidad de CU-12 (no aditivo): el valor v1 'under_review' (monto del
--     pago distinto al del pedido) no figura en v2; se decide allí si se conserva.
--   · Vencimiento automático de órdenes (decisión V1: transferencia 48 h hábiles, Mercado Pago
--     24 h) no necesita columna: se calcula desde created_at y payment_method.

ALTER TYPE order_status ADD VALUE IF NOT EXISTS 'preparing' AFTER 'paid';

ALTER TABLE orders
  ADD COLUMN payment_method       varchar(25)  NOT NULL DEFAULT 'mercado_pago',
  ADD COLUMN transfer_receipt_url varchar(500),
  ADD CONSTRAINT ck_orders_payment_method CHECK (payment_method IN ('mercado_pago', 'bank_transfer')),
  -- RN-13.4: el comprobante de transferencia solo existe en órdenes por transferencia.
  ADD CONSTRAINT ck_orders_receipt_only_transfer
    CHECK (transfer_receipt_url IS NULL OR payment_method = 'bank_transfer');

CREATE INDEX idx_orders_status_created ON orders (status, created_at);
