-- ════════════════════════════════════════════════════════════════════════════
--  0040 · Número de lote y reasignación en el kardex          (v2: CU-31 paso 10, A5; RNF-06)
-- ════════════════════════════════════════════════════════════════════════════
-- Verificado en producción (solo lectura, 2026-12-03): 0 compras y 0 ejemplares.
--
--   · purchase_number: CU-31 confirma "Lote #N recibido". Los id son uuid (decisión de la Fase 2),
--     así que hace falta un número legible, igual que quote_number (0037). IDENTITY: lo asigna la
--     base, único y creciente; puede tener huecos si una transacción se revierte.
--   · 'reallocation' en stock_movement_type: CU-31 A5 mueve unidades entre el stock B2C y la flota
--     en comodato. No es venta, ni reposición, ni un ajuste por recepción, merma o corrección, y el
--     kardex (stock_movements, protección de v1) tiene que registrar cada cambio de stock.
--     ADD VALUE es aditivo: no toca filas existentes.

ALTER TABLE supplier_purchases ADD COLUMN purchase_number bigint GENERATED ALWAYS AS IDENTITY;
ALTER TABLE supplier_purchases ADD CONSTRAINT uq_supplier_purchases_number UNIQUE (purchase_number);

ALTER TYPE stock_movement_type ADD VALUE IF NOT EXISTS 'reallocation';
