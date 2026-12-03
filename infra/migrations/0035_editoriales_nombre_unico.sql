-- ════════════════════════════════════════════════════════════════════════════
--  0035 · Editoriales: nombre único y slug obligatorio               (v2: CU-30 A2, CU-08)
-- ════════════════════════════════════════════════════════════════════════════
-- Viaja con el ABM de editoriales (CU-30 A2: "El servidor valida unicidad de name y slug").
--   · Nombre único sin distinguir mayúsculas: "Ruibal" y "ruibal" serían la misma editorial
--     para el usuario. Si hubiera duplicados previos la migración falla (y hay que resolverlos
--     a mano): en producción hay 0 editoriales al 2026-12-03.
--   · slug NOT NULL: 0024 ya lo completó para las existentes y el ABM siempre lo guarda.
--   · description queda NULLABLE en la base (el ABM la exige): no se inventan textos para las
--     editoriales previas.

CREATE UNIQUE INDEX uq_editorial_partners_name ON editorial_partners (lower(name));
ALTER TABLE editorial_partners ALTER COLUMN slug SET NOT NULL;
