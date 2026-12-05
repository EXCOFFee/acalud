-- ════════════════════════════════════════════════════════════════════════════
--  0045 · Número correlativo de reseña (v2: CU-35 paso 9 "Reseña #N"; decisión V27)
-- ════════════════════════════════════════════════════════════════════════════
-- Aditiva, mismo criterio que b2b_quotes.quote_number (0037) y service_tickets.ticket_number
-- (0043): el "#N" que muestran los CU es un IDENTITY único; el id sigue siendo el uuid.
-- Las filas existentes reciben su número al agregar la columna.

ALTER TABLE reviews
  ADD COLUMN review_number bigint GENERATED ALWAYS AS IDENTITY,
  ADD CONSTRAINT uq_reviews_review_number UNIQUE (review_number);
