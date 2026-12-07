-- ════════════════════════════════════════════════════════════════════════════
--  0055 · Retiro de Fase 2                                                  (V93)
-- ════════════════════════════════════════════════════════════════════════════
-- Se retiran del esquema las funciones de v1 que quedaron fuera de los 37 CU de v2. El código
-- anterior queda en la etiqueta git `v1-final`.
--
-- Datos de producción verificados en solo lectura antes de escribir esta migración (2026-12-07):
--   polls 0 · poll_options 0 · poll_responses 0 · proposals 1 · demos 0 · resources 0 · downloads 0
--   categories 0 · institutional_assignments 1 · institutional_inventories 1 · retrieval_items 0
--   carritos institucionales 0 · órdenes B2B de v1 0 · favoritos de recursos 0 ·
--   products.external_url / editorial_partners.external_website_url con datos: 0.
-- Lo único con datos son 1 propuesta, 1 asignación de licencias y 1 inventario de licencias, todos
-- de prueba. Las órdenes (`orders`, `order_items`) no se tocan: son historial de compras.

-- ── 1 · Referencias desde tablas que se conservan ───────────────────────────
-- Favoritos: los recursos ya no existen. La regla XOR (RN-09.2) queda solo entre producto y editorial.
ALTER TABLE favorites DROP CONSTRAINT IF EXISTS chk_favorites_xor_target;
ALTER TABLE favorites DROP COLUMN IF EXISTS resource_id;          -- también arrastra uq_favorite_resource
ALTER TABLE favorites ADD CONSTRAINT chk_favorites_xor_target CHECK ((product_id IS NOT NULL) <> (editorial_partner_id IS NOT NULL));

-- Productos: sin categoría ni enlace externo de compra (RN-07).
ALTER TABLE products DROP COLUMN IF EXISTS category_id;
ALTER TABLE products DROP COLUMN IF EXISTS external_url;

-- Editoriales: sin enlace de salida ni contador de clics (CU-08).
ALTER TABLE editorial_partners DROP COLUMN IF EXISTS external_website_url;

-- Carritos: uno por cuenta. Se retira el carrito institucional (parámetro `contexto`, V45).
DELETE FROM carts WHERE institution_context_id IS NOT NULL;
ALTER TABLE carts DROP CONSTRAINT IF EXISTS carts_user_institution_uq;
DROP INDEX IF EXISTS carts_personal_uq;
ALTER TABLE carts DROP COLUMN IF EXISTS institution_context_id;
CREATE UNIQUE INDEX carts_personal_uq ON carts (user_id);

-- ── 2 · Tablas de Fase 2 (hijas primero) ────────────────────────────────────
DROP TABLE IF EXISTS poll_responses;
DROP TABLE IF EXISTS poll_options;
DROP TABLE IF EXISTS polls;
DROP TABLE IF EXISTS proposals;
DROP TABLE IF EXISTS downloads;
DROP TABLE IF EXISTS resources;
DROP TABLE IF EXISTS demos;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS institutional_assignments;
DROP TABLE IF EXISTS institutional_inventories;

-- ── 3 · Tipos que quedaron sin uso ──────────────────────────────────────────
DROP TYPE IF EXISTS resource_type;
DROP TYPE IF EXISTS assignment_status;
DROP TYPE IF EXISTS proposal_status;
