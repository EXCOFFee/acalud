-- ════════════════════════════════════════════════════════════════════════════
--  0022 · Niveles habilitados para B2B + habilidades blandas    (v2: RN-08, CU-05, CU-07, CU-30)
-- ════════════════════════════════════════════════════════════════════════════
-- Fase 2 de la migración a v2, estrategia "expandir ahora, renombrar con cada CU" (decisión
-- del 2026-12-02): esta migración SOLO AGREGA. El código v1 no conoce estas columnas ni esta
-- tabla, así que sigue funcionando igual. La tabla `levels` se renombrará a
-- `educational_levels` (nombre de los CU v2) junto con el CU que reescriba su código.
--
-- Diferencias deliberadas con acalud_schema_v2.sql:
--   · Los id siguen siendo uuid (no BIGINT identity): cambiar el tipo rompería todas las
--     relaciones y los datos de producción sin ganancia funcional.
--   · RLS activado en la tabla nueva, igual que todas las de 0003 (deny-all; la app entra con
--     acalud_app, que tiene BYPASSRLS — 0020). Los GRANT los cubren los DEFAULT PRIVILEGES de 0020.

-- ── levels: qué niveles admite el Módulo B (RN-08) y su orden de presentación ──
ALTER TABLE levels
  ADD COLUMN allowed_in_b2b boolean  NOT NULL DEFAULT false,
  ADD COLUMN display_order  smallint NOT NULL DEFAULT 0;

COMMENT ON COLUMN levels.allowed_in_b2b IS
  'RN-08: solo Inicial, Primaria y Secundaria se habilitan en ludotecas B2B. Superior / Adultos es solo B2C (CU-05 RN-05.3, CU-07).';

-- Semilla del esquema v2 (sección 10). Los tres primeros ya existen desde 0004.
UPDATE levels SET allowed_in_b2b = true, display_order = 1 WHERE name = 'Inicial';
UPDATE levels SET allowed_in_b2b = true, display_order = 2 WHERE name = 'Primaria';
UPDATE levels SET allowed_in_b2b = true, display_order = 3 WHERE name = 'Secundaria';
INSERT INTO levels (name, allowed_in_b2b, display_order)
VALUES ('Superior / Adultos', false, 4)
ON CONFLICT (name) DO NOTHING;

-- ── soft_skills: habilidades blandas para curaduría y filtros (CU-07, ABM en CU-30) ──
CREATE TABLE soft_skills (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        varchar(100) NOT NULL UNIQUE,
  description text
);
ALTER TABLE soft_skills ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE soft_skills IS
  'Habilidades blandas del catálogo curado (CU-07 filtros; CU-30 las administra). Sin semilla: las carga el Administrador.';
