-- ════════════════════════════════════════════════════════════════════════════
--  0048 · Checkout B2C v2                           (v2: CU-12; RN-12.3, V49, V53)
-- ════════════════════════════════════════════════════════════════════════════
--   · Retiro en el punto Acalud (V49 → decisión del usuario 2026-12-05): nueva modalidad de envío,
--     sin costo y sin domicilio de entrega. La dirección del punto sale de ACALUD_PUNTO_RETIRO.
--   · RN-12.3: el stock se reserva al CREAR la orden y el carrito se vacía en la misma transacción.
--     El índice "un solo pedido pendiente por carrito" era la idempotencia de v1 (el carrito seguía
--     lleno hasta el pago). En v2 bloquearía una compra nueva mientras otra espera su transferencia
--     (hasta 48 h), así que se elimina: un doble envío encuentra el carrito ya vacío (422).
ALTER TYPE shipping_modality ADD VALUE IF NOT EXISTS 'acalud_pickup';

DROP INDEX IF EXISTS uq_orders_pending_per_cart;
