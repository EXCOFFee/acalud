-- ════════════════════════════════════════════════════════════════════════════
--  0054 · Fecha de compra mayorista en hora argentina                       (V92)
-- ════════════════════════════════════════════════════════════════════════════
--   · supplier_purchases.purchase_date nacía con CURRENT_DATE, que usa la zona horaria de la sesión
--     (UTC en Render): entre las 21:00 y las 24:00 de Argentina quedaba con la fecha de MAÑANA y las
--     métricas del CU-36 (corte "hasta") la contaban desfasada. Ahora el valor por defecto es la
--     fecha de Buenos Aires, igual que el INSERT del CU-31.
--   · Solo cambia el default: las compras ya cargadas no se tocan.
ALTER TABLE supplier_purchases
  ALTER COLUMN purchase_date SET DEFAULT ((now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date);
