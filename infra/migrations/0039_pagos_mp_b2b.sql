-- ════════════════════════════════════════════════════════════════════════════
--  0039 · Pagos de Mercado Pago de suscripciones B2B              (v2: CU-18 A6, RNF-04)
-- ════════════════════════════════════════════════════════════════════════════
-- RNF-04 pide un webhook "firmado e idempotente". El de la tienda guarda la idempotencia en
-- processed_payments, que está atado a orders (pedidos B2C). Decisión del usuario (2026-12-03):
-- el B2B tiene su propio webhook y no se mezcla con los pedidos (RN-01), así que lleva su propio
-- registro.
--
-- Un aviso de MP solo se registra cuando el pago llegó a un estado FINAL (aprobado o rechazado):
-- MP puede avisar primero "pending" y después "approved" con el mismo payment_id, y si el pending
-- consumiera el id, el aprobado se perdería como "repetido".
--
-- result: qué hizo Acalud con el aviso.
--   approved        → se aprobó la cotización y se creó la suscripción con este pago.
--   rejected        → MP rechazó el pago; la cotización sigue 'sent' (se puede reintentar).
--   amount_mismatch → MP cobró un monto distinto del acordado: no se aprueba en silencio.
--   not_approvable  → el pago entró pero la cotización ya no se podía aprobar (vencida, ya
--                     aprobada por otro medio, rechazada): lo revisa Acalud (posible reintegro).

CREATE TABLE b2b_mp_payments (
  payment_id              varchar(100)  PRIMARY KEY,
  quote_id                uuid          NOT NULL REFERENCES b2b_quotes(id) ON DELETE RESTRICT,
  mp_status               varchar(20)   NOT NULL CHECK (mp_status IN ('approved', 'rejected')),
  amount                  numeric(12,2) NOT NULL CHECK (amount >= 0),
  result                  varchar(20)   NOT NULL
                          CHECK (result IN ('approved', 'rejected', 'amount_mismatch', 'not_approvable')),
  subscription_payment_id uuid          UNIQUE REFERENCES subscription_payments(id) ON DELETE RESTRICT,
  received_at             timestamptz   NOT NULL DEFAULT now(),
  -- Solo un pago aprobado y aplicado queda ligado al registro de pago de la suscripción.
  CONSTRAINT ck_b2b_mp_payments_vinculo CHECK ((result = 'approved') = (subscription_payment_id IS NOT NULL))
);
CREATE INDEX idx_b2b_mp_payments_quote ON b2b_mp_payments (quote_id);
ALTER TABLE b2b_mp_payments ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE b2b_mp_payments IS
  'Avisos finales de Mercado Pago para suscripciones B2B (CU-18 A6): idempotencia del webhook y trazabilidad.';
