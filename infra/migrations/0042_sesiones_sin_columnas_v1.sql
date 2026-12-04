-- ════════════════════════════════════════════════════════════════════════════
--  0042 · game_sessions sin las columnas de v1                       (v2: CU-27, 28, 29; V17)
-- ════════════════════════════════════════════════════════════════════════════
-- Verificado en producción (solo lectura, 2026-12-04): 0 sesiones; las 4 columnas, vacías.
--
-- Cierre de la transición compatible de 0041 (decisión V17): CU-27, CU-28 y CU-29 v2 ya no leen
-- los campos de la sesión de v1 (aprendizajes clave, dificultades, "lo reutilizaría", ventana de
-- edición). Los reemplazan el núcleo fijo de v2 y los campos del cuestionario del PI (CU-25), que
-- guardan sus respuestas en session_field_answers. El CHECK de key_learnings cae con la columna.

ALTER TABLE game_sessions
  DROP COLUMN key_learnings,
  DROP COLUMN would_reuse,
  DROP COLUMN difficulties,
  DROP COLUMN editable_until;
