-- ════════════════════════════════════════════════════════════════════════════
--  0029 · Cuestionario de seguimiento del Proyecto Institucional (PI)
--         (v2: CU-25, 26, 27, 28, 29; RN-02, RN-05, RN-09, RN-25.1, RN-25.2)
-- ════════════════════════════════════════════════════════════════════════════
-- Fase 2 v2, estrategia aditiva (ver 0022).
--   · pi_form_templates / pi_form_fields / session_field_answers: del esquema v2 con id uuid e
--     índices en FK. "miembro" = institutional_teachers (ver 0027).
--   · game_sessions ya existe en v1: se le AGREGAN (nullables) las referencias v2 a suscripción,
--     préstamo físico y plantilla. Pasan a NOT NULL, y los límites de alumnos/duración cambian
--     a los de v2 (1–200 alumnos, 1–480 minutos), cuando se reescriba CU-26.
--   · La plantilla base de cada escuela se crea al registrarla (decisión V9, código de CU-16).

CREATE TABLE pi_form_templates (
  id                   uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id       uuid         NOT NULL REFERENCES institutions(id)           ON DELETE CASCADE,
  version_number       integer      NOT NULL CHECK (version_number >= 1),
  title                varchar(160) NOT NULL,
  is_active            boolean      NOT NULL DEFAULT true,
  created_by_member_id uuid         NOT NULL REFERENCES institutional_teachers(id) ON DELETE RESTRICT,
  created_at           timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT uq_pi_template_version UNIQUE (institution_id, version_number)
);
-- RN-05: exactamente una versión activa por institución.
CREATE UNIQUE INDEX uq_pi_form_templates_one_active ON pi_form_templates (institution_id) WHERE is_active;
CREATE INDEX idx_pi_form_templates_created_by ON pi_form_templates (created_by_member_id);

CREATE TABLE pi_form_fields (
  id            uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id   uuid         NOT NULL REFERENCES pi_form_templates(id) ON DELETE CASCADE,
  field_key     varchar(60)  NOT NULL,
  label         varchar(200) NOT NULL,
  -- RN-25.1: cinco tipos de campo.
  field_type    varchar(20)  NOT NULL
                CHECK (field_type IN ('scale_1_5', 'single_choice', 'multi_choice', 'boolean', 'short_text')),
  options_json  jsonb,
  is_required   boolean      NOT NULL DEFAULT false,
  display_order smallint     NOT NULL DEFAULT 0,
  CONSTRAINT uq_pi_field_key UNIQUE (template_id, field_key),
  CONSTRAINT ck_field_options_for_choice CHECK (
    field_type NOT IN ('single_choice', 'multi_choice')
    OR (options_json IS NOT NULL AND jsonb_typeof(options_json) = 'array' AND jsonb_array_length(options_json) >= 2))
);
COMMENT ON TABLE pi_form_fields IS
  'Campos parametrizables del PI por escuela. Prohibido definir campos de identidad o diagnósticos clínicos de alumnos (RN-02).';

ALTER TABLE game_sessions
  ADD COLUMN subscription_id  uuid REFERENCES subscriptions(id)     ON DELETE RESTRICT,
  ADD COLUMN physical_loan_id uuid REFERENCES physical_loans(id)    ON DELETE RESTRICT,
  ADD COLUMN template_id      uuid REFERENCES pi_form_templates(id) ON DELETE RESTRICT;
CREATE INDEX idx_game_sessions_sub_date ON game_sessions (subscription_id, session_date DESC);
CREATE INDEX idx_game_sessions_loan ON game_sessions (physical_loan_id);
CREATE INDEX idx_game_sessions_template ON game_sessions (template_id);

CREATE TABLE session_field_answers (
  id            uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    uuid          NOT NULL REFERENCES game_sessions(id)  ON DELETE CASCADE,
  field_id      uuid          NOT NULL REFERENCES pi_form_fields(id) ON DELETE RESTRICT,
  value_text    text,
  value_number  numeric(10,2),
  value_boolean boolean,
  value_json    jsonb,
  CONSTRAINT uq_session_field UNIQUE (session_id, field_id),
  CONSTRAINT ck_answer_has_value CHECK (
    value_text IS NOT NULL OR value_number IS NOT NULL OR value_boolean IS NOT NULL OR value_json IS NOT NULL)
);
CREATE INDEX idx_session_field_answers_field ON session_field_answers (field_id);

ALTER TABLE pi_form_templates     ENABLE ROW LEVEL SECURITY;
ALTER TABLE pi_form_fields        ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_field_answers ENABLE ROW LEVEL SECURITY;
