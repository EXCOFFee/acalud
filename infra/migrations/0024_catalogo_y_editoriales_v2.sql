-- ════════════════════════════════════════════════════════════════════════════
--  0024 · Columnas v2 de editoriales y juegos            (v2: CU-07, CU-08, CU-30, RN-08.2)
-- ════════════════════════════════════════════════════════════════════════════
-- Fase 2 v2, estrategia aditiva (ver 0022). Solo se AGREGAN columnas.
--
-- Las columnas que v2 declara NOT NULL (descripción pedagógica, edades, jugadores, duración,
-- slug) entran como NULLABLE: los juegos y editoriales existentes no tienen esos datos y un
-- NOT NULL haría fallar la migración en producción. El NOT NULL se exige en la unidad del
-- CU-30, cuando el ABM permita cargarlos. Los CHECK de rango sí van ya (un NULL los satisface).
--
-- Quedan para su CU (renombres/retiros, no aditivos): products.stock → retail_stock,
-- products.price → retail_price, name → title, umbral mayorista >= 2 (CU-10/30), y el retiro de
-- products.external_url / editorial_partners.external_website_url (RN-07, CU-08).

-- ── editorial_partners (CU-08, CU-30) ──
ALTER TABLE editorial_partners
  ADD COLUMN slug                 varchar(160),
  ADD COLUMN is_own_brand         boolean      NOT NULL DEFAULT false,
  ADD COLUMN contact_email        varchar(255),
  ADD COLUMN wholesale_margin_pct numeric(5,2),
  ADD COLUMN updated_at           timestamptz  NOT NULL DEFAULT now(),
  ADD CONSTRAINT ck_editorial_margin_range
    CHECK (wholesale_margin_pct IS NULL OR (wholesale_margin_pct >= 0 AND wholesale_margin_pct <= 100));

COMMENT ON COLUMN editorial_partners.slug IS 'Ruta pública /editoriales/[slug] (CU-08).';
COMMENT ON COLUMN editorial_partners.is_own_brand IS 'Marca propia de Acalud en la misma tabla (CU-08 RN-08.1).';
COMMENT ON COLUMN editorial_partners.contact_email IS 'Interno: nunca se expone en la API pública (CU-08 RN-08.2).';
COMMENT ON COLUMN editorial_partners.wholesale_margin_pct IS 'Interno: nunca se expone en la API pública (CU-08 RN-08.2).';

-- Slug para las editoriales existentes: minúsculas, sin acentos, no alfanumérico → guion.
-- Si dos nombres dan el mismo slug, el segundo recibe sufijo -2, -3…
WITH base AS (
  SELECT id,
         trim(both '-' FROM regexp_replace(
           translate(lower(name), 'áéíóúàèìòùäëïöüâêîôûñç', 'aeiouaeiouaeiouaeiounc'),
           '[^a-z0-9]+', '-', 'g')) AS s,
         created_at
    FROM editorial_partners
), numerado AS (
  SELECT id, s, row_number() OVER (PARTITION BY s ORDER BY created_at, id) AS n FROM base
)
UPDATE editorial_partners e
   SET slug = CASE WHEN n.n = 1 THEN n.s ELSE n.s || '-' || n.n END
  FROM numerado n
 WHERE n.id = e.id;

CREATE UNIQUE INDEX uq_editorial_partners_slug ON editorial_partners (slug);

CREATE TRIGGER trg_editorial_partners_updated BEFORE UPDATE ON editorial_partners
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── products (CU-07 ficha y filtros, CU-30 ABM) ──
ALTER TABLE products
  ADD COLUMN sku                   varchar(60),
  ADD COLUMN pedagogical_summary   text,
  ADD COLUMN continuity_plan_notes text,
  ADD COLUMN tutorial_url          varchar(500),
  ADD COLUMN min_age               smallint,
  ADD COLUMN max_age               smallint,
  ADD COLUMN min_players           smallint,
  ADD COLUMN max_players           smallint,
  ADD COLUMN duration_minutes      smallint,
  ADD CONSTRAINT ck_products_min_age      CHECK (min_age IS NULL OR min_age >= 3),
  ADD CONSTRAINT ck_products_age_range    CHECK (max_age IS NULL OR min_age IS NULL OR max_age >= min_age),
  ADD CONSTRAINT ck_products_min_players  CHECK (min_players IS NULL OR min_players >= 1),
  ADD CONSTRAINT ck_products_player_range CHECK (max_players IS NULL OR min_players IS NULL OR max_players >= min_players),
  ADD CONSTRAINT ck_products_duration     CHECK (duration_minutes IS NULL OR duration_minutes > 0);

-- SKU único entre los que lo tienen (CU-30; base del asset_code ACA-[SKU]-[NNNN] de CU-31).
CREATE UNIQUE INDEX uq_products_sku ON products (sku) WHERE sku IS NOT NULL;
