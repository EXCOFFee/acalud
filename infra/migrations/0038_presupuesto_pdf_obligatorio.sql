-- ════════════════════════════════════════════════════════════════════════════
--  0038 · Presupuesto emitido = con PDF                                (v2: CU-33 RN-33.1, A7)
-- ════════════════════════════════════════════════════════════════════════════
-- RN-33.1: "Ninguna cotización puede pasar a estado sent sin custom_price definido, valid_until
-- [...] y pdf_url generado". El CHECK de la 0027 cubría precio y vigencia pero no el PDF.
-- A7 lo exige explícito: "la cotización no pasa a sent sin un pdf_url válido". Con esto, la base
-- misma rechaza el estado inconsistente aunque un futuro código se olvide de generar el PDF.
--
-- Verificado en producción (solo lectura, 2026-12-03): 0 cotizaciones → nada viola la regla.
-- La vigencia "igual o posterior a la emisión" no va acá: un CHECK no puede depender de la fecha
-- de hoy (dejaría de cumplirse solo con el paso del tiempo); la valida el caso de uso.

ALTER TABLE b2b_quotes DROP CONSTRAINT ck_quote_sent_has_price;
ALTER TABLE b2b_quotes ADD CONSTRAINT ck_quote_sent_has_price
  CHECK (status NOT IN ('sent', 'approved')
         OR (custom_price IS NOT NULL AND valid_until IS NOT NULL AND pdf_url IS NOT NULL));
