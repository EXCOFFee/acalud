-- ════════════════════════════════════════════════════════════════════════════
--  0033 · Un usuario puede ser encargado de varias instituciones          (v2: CU-16 RN-16.2)
-- ════════════════════════════════════════════════════════════════════════════
-- Primer paso de "contraer" de la estrategia expandir/contraer (ver 0022): viaja junto con el
-- código de CU-16 v2, que deja de rechazar al usuario ya vinculado.
--
-- v1 (CU-23 RN-003) limitaba a un encargado por usuario con este índice parcial. v2 RN-16.2:
-- "Un usuario puede pertenecer a más de una institución educativa (con rol docente o encargado
-- independiente en cada una)". La unicidad que SÍ sigue vigente es una membresía por usuario e
-- institución (uq_institution_user, 0014; CU-21 RN-21.1).

DROP INDEX IF EXISTS uq_single_admin_per_user;
