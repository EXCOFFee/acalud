-- ════════════════════════════════════════════════════════════════════════════
--  0036 · Productos: reglas v2 del ABM                            (v2: CU-30, RN-07, RN-30.1)
-- ════════════════════════════════════════════════════════════════════════════
-- Viaja con el ABM de productos v2. Verificado en producción (solo lectura, 2026-12-03):
-- 1 producto, marca propia, sin URL externa y sin regla de descuento → ningún dato viola lo nuevo.
--
--   · RN-07: se quita own_brand_url_consistency, que OBLIGABA a cargar URL externa de compra en
--     los juegos de terceros. En v2 no hay enlaces de compra externos y la marca propia sale de
--     la editorial (editorial_partners.is_own_brand). La columna external_url queda hasta que
--     se reescriba el catálogo público (CU-07/08): el ABM v2 ya la guarda en NULL.
--   · RN-30.1: descuento por volumen = umbral >= 2 Y porcentaje > 0 y <= 100, los dos juntos o
--     ninguno (v2: chk_products_wholesale_consistency). Reemplaza las tres reglas v1 más laxas.

ALTER TABLE products DROP CONSTRAINT own_brand_url_consistency;

ALTER TABLE products DROP CONSTRAINT wholesale_threshold_positive;
ALTER TABLE products DROP CONSTRAINT wholesale_discount_range;
ALTER TABLE products DROP CONSTRAINT wholesale_pair_consistency;
-- Los IS NOT NULL explícitos corrigen el CHECK del esquema v2: con un solo campo en NULL, la
-- segunda mitad da "desconocido" y un CHECK desconocido se considera CUMPLIDO (lógica de tres
-- valores de SQL), así que "umbral 5, porcentaje NULL" se colaba.
ALTER TABLE products ADD CONSTRAINT chk_products_wholesale_consistency CHECK (
  (wholesale_threshold IS NULL AND wholesale_discount_percent IS NULL)
  OR (wholesale_threshold IS NOT NULL AND wholesale_discount_percent IS NOT NULL
      AND wholesale_threshold >= 2 AND wholesale_discount_percent > 0 AND wholesale_discount_percent <= 100)
);

-- Índice para el filtro por editorial del listado del Backoffice (CU-30 paso 3).
CREATE INDEX IF NOT EXISTS idx_products_editorial ON products (editorial_partner_id);
