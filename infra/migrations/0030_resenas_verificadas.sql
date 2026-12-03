-- ════════════════════════════════════════════════════════════════════════════
--  0030 · Reseñas pedagógicas verificadas + reportes            (v2: CU-07, CU-15, CU-35; RN-06; V7)
-- ════════════════════════════════════════════════════════════════════════════
-- Fase 2 v2, estrategia aditiva (ver 0022).
--   · reviews: del esquema v2 con id uuid, índices en FK y updated_at por trigger.
--   · V7 (decisión 2026-12-02): reportar no oculta la reseña; queda 'flagged' y visible hasta
--     que el Administrador decide (CU-35). review_reports registra un reporte por usuario y
--     reseña, para que un mismo usuario no pueda reportar en masa.
--   · V6 (elegibilidad por uso propio del juego) se valida en el código de CU-15: cruza
--     préstamos y sesiones, algo que un CHECK no puede expresar.

CREATE TABLE reviews (
  id                     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                uuid        NOT NULL REFERENCES users(id)        ON DELETE RESTRICT,
  product_id             uuid        NOT NULL REFERENCES products(id)     ON DELETE CASCADE,
  verification_source    varchar(20) NOT NULL CHECK (verification_source IN ('b2c_order', 'b2b_ludoteca')),
  order_id               uuid        REFERENCES orders(id)                ON DELETE SET NULL,
  institution_id         uuid        REFERENCES institutions(id)          ON DELETE SET NULL,
  level_applied_id       uuid        NOT NULL REFERENCES levels(id)       ON DELETE RESTRICT,
  rating                 smallint    NOT NULL CHECK (rating BETWEEN 1 AND 5),
  -- RN-15.3: comentario de al menos 15 caracteres.
  comment                text        NOT NULL CHECK (char_length(trim(comment)) >= 15),
  is_institutional_badge boolean     NOT NULL DEFAULT false,
  moderation_status      varchar(20) NOT NULL DEFAULT 'published'
                         CHECK (moderation_status IN ('published', 'flagged', 'hidden')),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  -- RN-06: una reseña por usuario y producto.
  CONSTRAINT uq_review_user_product UNIQUE (user_id, product_id),
  CONSTRAINT ck_review_verification_source CHECK (
    (verification_source = 'b2c_order' AND order_id IS NOT NULL)
    OR (verification_source = 'b2b_ludoteca' AND institution_id IS NOT NULL)),
  -- RN-35.1: el Aval Institucional solo en reseñas de escuela, y ocultarla lo quita. Se admite en
  -- 'flagged' a propósito: por V7 un reporte no debe sacarle el aval. Que solo se OTORGUE sobre
  -- reseñas 'published' lo valida el código de CU-35.
  CONSTRAINT ck_review_badge CHECK (
    NOT is_institutional_badge
    OR (verification_source = 'b2b_ludoteca' AND moderation_status <> 'hidden'))
);
CREATE INDEX idx_reviews_product_visible ON reviews (product_id) WHERE moderation_status IN ('published', 'flagged');
CREATE INDEX idx_reviews_order ON reviews (order_id);
CREATE INDEX idx_reviews_institution ON reviews (institution_id);
CREATE INDEX idx_reviews_level ON reviews (level_applied_id);
CREATE INDEX idx_reviews_moderation ON reviews (moderation_status, created_at DESC);

CREATE TRIGGER trg_reviews_updated BEFORE UPDATE ON reviews
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE review_reports (
  review_id  uuid        NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  user_id    uuid        NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- V7: un reporte por usuario y reseña.
  PRIMARY KEY (review_id, user_id)
);
CREATE INDEX idx_review_reports_user ON review_reports (user_id);

ALTER TABLE reviews        ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_reports ENABLE ROW LEVEL SECURITY;
