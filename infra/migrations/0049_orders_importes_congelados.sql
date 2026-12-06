-- ════════════════════════════════════════════════════════════════════════════
--  0049 · Importes congelados de la orden            (v2: CU-13; RN-13.3, V55)
-- ════════════════════════════════════════════════════════════════════════════
-- El modelo de datos de CU-12/CU-13 guarda en `orders` el subtotal bruto y el descuento total
-- (además del envío y el total). v1 solo guardaba el total y el envío.
--   · Las órdenes anteriores se recalculan desde sus líneas: `unit_price` es el precio YA con el
--     descuento por volumen (`discount_applied` es el porcentaje), así que el bruto de cada línea es
--     unit_price / (1 − pct/100) redondeado al centavo.
--   · Las órdenes sin líneas quedan con subtotal = total − envío y descuento 0.
--   · idx_orders_user_created (RNF-05 de CU-13): historial paginado del comprador, el más reciente primero.
ALTER TABLE orders
  ADD COLUMN subtotal numeric(12,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  ADD COLUMN discount_total numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_total >= 0);

UPDATE orders o
   SET subtotal = x.bruto,
       discount_total = GREATEST(x.bruto - x.neto, 0)
  FROM (
    SELECT order_id,
           sum(quantity * round(unit_price * 100 / (100 - LEAST(discount_applied, 99)), 2)) AS bruto,
           sum(quantity * unit_price) AS neto
      FROM order_items
     GROUP BY order_id
  ) x
 WHERE x.order_id = o.id;

UPDATE orders o
   SET subtotal = GREATEST(total_amount - shipping_cost, 0)
 WHERE NOT EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id);

CREATE INDEX idx_orders_user_created ON orders (user_id, created_at DESC);
DROP INDEX idx_orders_user;
