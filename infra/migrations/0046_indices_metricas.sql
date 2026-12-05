-- ════════════════════════════════════════════════════════════════════════════
--  0046 · Índices del tablero comercial (v2: CU-36, RNF-05: un año en menos de 2,5 s)
-- ════════════════════════════════════════════════════════════════════════════
-- Índices para las agregaciones del tablero; no cambia datos.
--   · order_items(product_id): ventas por juego y unidades vendidas por producto en alertas de stock.
--   · subscription_payments(status, paid_at): cobros B2B aprobados del período.
--   · subscriptions(status, next_billing_date): cartera por estado y vencimientos próximos.
CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items (product_id);
CREATE INDEX IF NOT EXISTS idx_subscription_payments_status_paid ON subscription_payments (status, paid_at);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status_billing ON subscriptions (status, next_billing_date);
