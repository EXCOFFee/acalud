-- ════════════════════════════════════════════════════════════════════════════
--  0047 · Favoritos solo de juegos y editoriales          (v2: CU-09; RN-09.1 a RN-09.3)
-- ════════════════════════════════════════════════════════════════════════════
-- Decisión del usuario (2026-12-05): la columna `resource_id` NO se borra ahora; queda sin uso y se
-- elimina junto con el resto de Fase 2 (etiqueta `v1-final`). Acá solo se la prohíbe.
--   · Los favoritos de recursos descargables se retiran (RN-09.1). En producción no había ninguno;
--     el DELETE deja la migración segura aunque aparezca alguno.
--   · chk_favorites_xor_target (RN-09.2): exactamente UNO entre producto y editorial, y sin recurso.
--   · Índices únicos por usuario con los nombres del CU (RN-09.3).
--   · Índice para "Mis Favoritos", ordenado por fecha de guardado descendente.
DELETE FROM favorites WHERE resource_id IS NOT NULL;

ALTER TABLE favorites DROP CONSTRAINT favorite_exactly_one_target;
ALTER TABLE favorites ADD CONSTRAINT chk_favorites_xor_target CHECK (
  resource_id IS NULL AND ((product_id IS NOT NULL) <> (editorial_partner_id IS NOT NULL))
);

ALTER INDEX uq_favorite_product RENAME TO ux_favorites_user_product;
ALTER INDEX uq_favorite_partner RENAME TO ux_favorites_user_editorial;

CREATE INDEX idx_favorites_user_created ON favorites (user_id, created_at DESC);
