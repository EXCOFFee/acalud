-- ════════════════════════════════════════════════════════════════════════════
--  0025 · Institución B2B (gestión, entidad de facturación, varios niveles) + paquetes base
--         (v2: CU-16, CU-17, CU-30; RN-08, RN-16.3, RN-17.1)
-- ════════════════════════════════════════════════════════════════════════════
-- Fase 2 v2, estrategia aditiva (ver 0022).
--   · institutions: management_type y billing_entity_name (CU-16, RN-16.3, Decreto 2299/11
--     Art. 27). Nullables: las instituciones v1 no los tienen; CU-16 los exige al reescribirse.
--   · institution_levels: v2 admite varios niveles por escuela. Se copia el level_id único v1.
--   · ludoteca_packages / _items: paquetes base orientativos por nivel B2B (CU-17 RN-17.1;
--     ABM en CU-30).
--   · fn_enforce_b2b_educational_level: el trigger del esquema v2 (RN-08), adaptado a los
--     nombres de columna actuales (level_id / target_level_id).

ALTER TABLE institutions
  ADD COLUMN management_type     varchar(20),
  ADD COLUMN billing_entity_name varchar(200),
  ADD CONSTRAINT ck_institutions_management_type
    CHECK (management_type IS NULL OR management_type IN ('estatal', 'privada'));

COMMENT ON COLUMN institutions.billing_entity_name IS
  'Razón social o Cooperadora Escolar a la que se emite el presupuesto (Decreto 2299/11 Art. 27; CU-16 RN-16.3).';

CREATE TABLE institution_levels (
  institution_id uuid NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  level_id       uuid NOT NULL REFERENCES levels(id)       ON DELETE RESTRICT,
  PRIMARY KEY (institution_id, level_id)
);
CREATE INDEX idx_institution_levels_level ON institution_levels (level_id);

CREATE TABLE ludoteca_packages (
  id                     uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  name                   varchar(150)  NOT NULL UNIQUE,
  description            text          NOT NULL,
  target_level_id        uuid          NOT NULL REFERENCES levels(id) ON DELETE RESTRICT,
  base_monthly_price     numeric(12,2) NOT NULL CHECK (base_monthly_price >= 0),
  base_annual_price      numeric(12,2) NOT NULL CHECK (base_annual_price >= 0),
  included_workshops_qty smallint      NOT NULL DEFAULT 0 CHECK (included_workshops_qty >= 0),
  is_active              boolean       NOT NULL DEFAULT true
);
CREATE INDEX idx_ludoteca_packages_level ON ludoteca_packages (target_level_id);

CREATE TABLE ludoteca_package_items (
  package_id uuid    NOT NULL REFERENCES ludoteca_packages(id) ON DELETE CASCADE,
  product_id uuid    NOT NULL REFERENCES products(id)          ON DELETE RESTRICT,
  quantity   integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (package_id, product_id)
);
CREATE INDEX idx_ludoteca_package_items_product ON ludoteca_package_items (product_id);

ALTER TABLE institution_levels     ENABLE ROW LEVEL SECURITY;
ALTER TABLE ludoteca_packages      ENABLE ROW LEVEL SECURITY;
ALTER TABLE ludoteca_package_items ENABLE ROW LEVEL SECURITY;

-- RN-08: solo niveles con allowed_in_b2b en instituciones y paquetes.
CREATE FUNCTION fn_enforce_b2b_educational_level() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_level_id uuid;
  v_allowed  boolean;
BEGIN
  IF TG_TABLE_NAME = 'institution_levels' THEN
    v_level_id := NEW.level_id;
  ELSE
    v_level_id := NEW.target_level_id;
  END IF;

  SELECT allowed_in_b2b INTO v_allowed FROM levels WHERE id = v_level_id;

  IF v_allowed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'RN-08: El nivel educativo % no está habilitado para el módulo B2B de ludotecas.', v_level_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_institution_levels_b2b BEFORE INSERT OR UPDATE ON institution_levels
  FOR EACH ROW EXECUTE FUNCTION fn_enforce_b2b_educational_level();
CREATE TRIGGER trg_ludoteca_packages_b2b BEFORE INSERT OR UPDATE ON ludoteca_packages
  FOR EACH ROW EXECUTE FUNCTION fn_enforce_b2b_educational_level();

-- Datos existentes: el nivel único v1 de cada institución (todos los niveles v1 son B2B).
INSERT INTO institution_levels (institution_id, level_id)
SELECT id, level_id FROM institutions WHERE level_id IS NOT NULL;
