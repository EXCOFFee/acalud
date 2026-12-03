-- ════════════════════════════════════════════════════════════════════════════
--  0027 · Cotizaciones, suscripciones y pagos B2B
--         (v2: CU-17, CU-18, CU-33, CU-34, CU-37; RN-18.1, RN-18.2, RN-37.2; decisiones V3, N2)
-- ════════════════════════════════════════════════════════════════════════════
-- Fase 2 v2, estrategia aditiva (ver 0022). Tablas del esquema v2 con estas diferencias:
--   · id uuid; índices en todas las FK; updated_at mantenido por trigger (v2 no lo tenía).
--   · "miembro" = institutional_teachers (se renombrará a institution_members con CU-16/21;
--     las FK sobreviven al RENAME).
--   · V3: subscriptions admite 'cancelled' (alta pendiente cancelada antes de empezar, CU-20 A2).
--   · N2 (CU-37): subscription_payments.rejection_reason, para mostrarle al Encargado el motivo
--     obligatorio del rechazo de CU-34.
--   · RN-37.2 (CU-37): un solo comprobante pending_review o approved por período.
--   · CHECK extra: un pago rechazado debe tener motivo, y solo un pago rechazado puede tenerlo.

CREATE TABLE b2b_quotes (
  id                     uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id         uuid          NOT NULL REFERENCES institutions(id)           ON DELETE RESTRICT,
  requested_by_member_id uuid          NOT NULL REFERENCES institutional_teachers(id) ON DELETE RESTRICT,
  base_package_id        uuid          REFERENCES ludoteca_packages(id)              ON DELETE SET NULL,
  billing_cycle          varchar(15)   NOT NULL CHECK (billing_cycle IN ('monthly', 'annual')),
  custom_workshops_qty   smallint      NOT NULL DEFAULT 0 CHECK (custom_workshops_qty >= 0),
  custom_price           numeric(12,2) CHECK (custom_price IS NULL OR custom_price >= 0),
  status                 varchar(20)   NOT NULL DEFAULT 'requested'
                         CHECK (status IN ('requested', 'sent', 'approved', 'rejected', 'expired')),
  valid_until            date,
  pdf_url                varchar(500),
  admin_notes            text,
  created_at             timestamptz   NOT NULL DEFAULT now(),
  updated_at             timestamptz   NOT NULL DEFAULT now(),
  -- CU-33 RN-33.1: una cotización emitida o aprobada tiene precio y vigencia.
  CONSTRAINT ck_quote_sent_has_price
    CHECK (status NOT IN ('sent', 'approved') OR (custom_price IS NOT NULL AND valid_until IS NOT NULL))
);
CREATE INDEX idx_b2b_quotes_institution ON b2b_quotes (institution_id, created_at DESC);
CREATE INDEX idx_b2b_quotes_requested_by ON b2b_quotes (requested_by_member_id);
CREATE INDEX idx_b2b_quotes_package ON b2b_quotes (base_package_id);
CREATE INDEX idx_b2b_quotes_status ON b2b_quotes (status);

CREATE TABLE b2b_quote_items (
  id         uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id   uuid    NOT NULL REFERENCES b2b_quotes(id) ON DELETE CASCADE,
  product_id uuid    NOT NULL REFERENCES products(id)   ON DELETE RESTRICT,
  quantity   integer NOT NULL CHECK (quantity > 0),
  -- CU-17 RN-17.2: un juego no se repite dentro de una cotización.
  CONSTRAINT uq_quote_product UNIQUE (quote_id, product_id)
);
CREATE INDEX idx_b2b_quote_items_product ON b2b_quote_items (product_id);

CREATE TABLE subscriptions (
  id                uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id    uuid          NOT NULL REFERENCES institutions(id) ON DELETE RESTRICT,
  -- RN-18.2: una cotización aprobada origina exactamente una suscripción.
  quote_id          uuid          NOT NULL UNIQUE REFERENCES b2b_quotes(id) ON DELETE RESTRICT,
  billing_cycle     varchar(15)   NOT NULL CHECK (billing_cycle IN ('monthly', 'annual')),
  agreed_price      numeric(12,2) NOT NULL CHECK (agreed_price >= 0),
  status            varchar(30)   NOT NULL DEFAULT 'pending_payment'
                    CHECK (status IN ('pending_payment', 'active', 'past_due',
                                      'cancellation_requested', 'retrieving', 'closed', 'cancelled')),
  start_date        date,
  next_billing_date date,
  cancelled_at      timestamptz,
  created_at        timestamptz   NOT NULL DEFAULT now(),
  updated_at        timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX idx_subscriptions_institution ON subscriptions (institution_id, status);

CREATE TABLE subscription_payments (
  id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id  uuid          NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  period_start     date          NOT NULL,
  period_end       date          NOT NULL,
  amount           numeric(12,2) NOT NULL CHECK (amount >= 0),
  payment_method   varchar(25)   NOT NULL CHECK (payment_method IN ('transfer', 'purchase_order', 'mercado_pago')),
  receipt_url      varchar(500),
  status           varchar(20)   NOT NULL DEFAULT 'pending_review'
                   CHECK (status IN ('pending_review', 'approved', 'rejected')),
  rejection_reason text,
  paid_at          timestamptz,
  created_at       timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT ck_payment_period CHECK (period_end >= period_start),
  -- N2 + CU-34 ("motivo obligatorio"): rechazado ⇔ tiene motivo no vacío.
  CONSTRAINT ck_payment_rejection_reason
    CHECK ((status = 'rejected') = (rejection_reason IS NOT NULL AND char_length(trim(rejection_reason)) > 0))
);
-- RN-37.2: un único comprobante vigente (en revisión o aprobado) por suscripción y período.
CREATE UNIQUE INDEX uq_subscription_payment_period_vigente
  ON subscription_payments (subscription_id, period_start)
  WHERE status IN ('pending_review', 'approved');
CREATE INDEX idx_subscription_payments_subscription ON subscription_payments (subscription_id, period_start DESC);

CREATE TRIGGER trg_b2b_quotes_updated BEFORE UPDATE ON b2b_quotes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_subscriptions_updated BEFORE UPDATE ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE b2b_quotes            ENABLE ROW LEVEL SECURITY;
ALTER TABLE b2b_quote_items       ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions         ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_payments ENABLE ROW LEVEL SECURITY;
