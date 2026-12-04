-- ════════════════════════════════════════════════════════════════════════════
--  0041 · Sesiones áulicas v2 sobre préstamos físicos       (v2: CU-26; RN-02, RN-05, RN-26.1)
-- ════════════════════════════════════════════════════════════════════════════
-- Verificado en producción (solo lectura, 2026-12-04): 0 sesiones y 0 respuestas.
--
--   · Nombres del esquema v2: teacher_member_id, course_group (hasta 80) y general_satisfaction.
--   · Rangos de v2: 1–200 alumnos y 1–480 minutos (v1: 1–100 y 5–240).
--   · Toda sesión nace de un préstamo físico, en una suscripción y con la versión del cuestionario
--     vigente (RN-26.1, RN-05): las tres referencias que agregó 0029 pasan a NOT NULL.
--   · Transición compatible (decisión del usuario, 2026-12-04): las columnas de v1 que v2 no tiene
--     (key_learnings, would_reuse, difficulties, editable_until) quedan OPCIONALES hasta reescribir
--     CU-27/28/29, que todavía las leen; ahí se eliminan.
--   · idempotency_key (decisión del usuario, 2026-12-04): un reintento de "Guardar Sesión" con la
--     misma clave devuelve la sesión ya creada en lugar de duplicarla (CU-26 A7, redes 4G / APK).

ALTER TABLE game_sessions RENAME COLUMN institutional_teacher_id TO teacher_member_id;
ALTER TABLE game_sessions RENAME COLUMN group_name               TO course_group;
ALTER TABLE game_sessions RENAME COLUMN teacher_satisfaction     TO general_satisfaction;
ALTER TABLE game_sessions RENAME CONSTRAINT game_sessions_teacher_id_fkey TO game_sessions_teacher_member_id_fkey;
ALTER TABLE game_sessions RENAME CONSTRAINT game_sessions_teacher_satisfaction_check TO game_sessions_general_satisfaction_check;

ALTER TABLE game_sessions ALTER COLUMN course_group TYPE varchar(80);

ALTER TABLE game_sessions DROP CONSTRAINT game_sessions_student_count_check;
ALTER TABLE game_sessions DROP CONSTRAINT game_sessions_duration_minutes_check;
ALTER TABLE game_sessions ADD CONSTRAINT game_sessions_student_count_check    CHECK (student_count BETWEEN 1 AND 200);
ALTER TABLE game_sessions ADD CONSTRAINT game_sessions_duration_minutes_check CHECK (duration_minutes BETWEEN 1 AND 480);

ALTER TABLE game_sessions
  ALTER COLUMN subscription_id  SET NOT NULL,
  ALTER COLUMN physical_loan_id SET NOT NULL,
  ALTER COLUMN template_id      SET NOT NULL;

-- Columnas de v1 (CU-27/28/29 todavía las leen): opcionales.
ALTER TABLE game_sessions ALTER COLUMN key_learnings DROP NOT NULL;
ALTER TABLE game_sessions ALTER COLUMN would_reuse   DROP NOT NULL;
ALTER TABLE game_sessions ALTER COLUMN would_reuse   DROP DEFAULT;

ALTER TABLE game_sessions ADD COLUMN idempotency_key uuid;
CREATE UNIQUE INDEX uq_game_sessions_idempotency ON game_sessions (teacher_member_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

COMMENT ON TABLE game_sessions IS
  'Núcleo fijo anonimizado a nivel curso/grupo de sesiones áulicas (Decreto 2299/11 y Ley 25.326).';
