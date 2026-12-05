-- ════════════════════════════════════════════════════════════════════════════
--  0044 · Backoffice de órdenes B2C (v2: CU-32; RN-32.2, RN-32.4; decisiones V24, V25)
-- ════════════════════════════════════════════════════════════════════════════
-- Aditiva:
--   · stock_movement_type suma 'sale_reversal': la cancelación de una orden devuelve al stock
--     B2C lo que el kardex registró como vendido para ESA orden (V24), con su propio tipo para
--     que las métricas (CU-36) distingan ventas anuladas de ajustes manuales (V25). ADD VALUE
--     corre dentro de la transacción del migrador (PG ≥ 12) porque el valor no se usa acá.
--   · orders.tracking_code admite hasta 120 caracteres (CU-32 paso 7); ensanchar un varchar
--     no reescribe la tabla.

ALTER TYPE stock_movement_type ADD VALUE IF NOT EXISTS 'sale_reversal';

ALTER TABLE orders ALTER COLUMN tracking_code TYPE varchar(120);
