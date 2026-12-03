-- ════════════════════════════════════════════════════════════════════════════
--  0023 · Etiquetas pedagógicas de juegos y perfil docente múltiple   (v2: CU-05, CU-07, CU-30)
-- ════════════════════════════════════════════════════════════════════════════
-- Fase 2 v2, estrategia aditiva (ver 0022). Tablas puente del esquema v2:
--   · product_levels / product_subjects / product_soft_skills: curaduría del catálogo (CU-07
--     filtros; CU-30 las carga). v1 no vinculaba juegos con niveles ni materias.
--   · teacher_profile_levels / teacher_profile_subjects: CU-05 pasa de UN nivel y UNA materia a
--     selección múltiple. Las columnas v1 teacher_profiles.level_id / subject_id se conservan
--     hasta que se reescriba CU-05; acá se copian sus valores para no perder datos.
--
-- Igual que v2: PK compuesta (sin id propio). Agregado respecto de v2: índice en la segunda
-- columna de cada PK, porque Postgres no indexa las FK solo y la PK solo cubre la primera.

CREATE TABLE product_levels (
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  level_id   uuid NOT NULL REFERENCES levels(id)   ON DELETE RESTRICT,
  PRIMARY KEY (product_id, level_id)
);
CREATE INDEX idx_product_levels_level ON product_levels (level_id);

CREATE TABLE product_subjects (
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  PRIMARY KEY (product_id, subject_id)
);
CREATE INDEX idx_product_subjects_subject ON product_subjects (subject_id);

CREATE TABLE product_soft_skills (
  product_id    uuid NOT NULL REFERENCES products(id)    ON DELETE CASCADE,
  soft_skill_id uuid NOT NULL REFERENCES soft_skills(id) ON DELETE RESTRICT,
  PRIMARY KEY (product_id, soft_skill_id)
);
CREATE INDEX idx_product_soft_skills_skill ON product_soft_skills (soft_skill_id);

CREATE TABLE teacher_profile_levels (
  teacher_user_id uuid NOT NULL REFERENCES teacher_profiles(user_id) ON DELETE CASCADE,
  level_id        uuid NOT NULL REFERENCES levels(id)                ON DELETE RESTRICT,
  PRIMARY KEY (teacher_user_id, level_id)
);
CREATE INDEX idx_teacher_profile_levels_level ON teacher_profile_levels (level_id);

CREATE TABLE teacher_profile_subjects (
  teacher_user_id uuid NOT NULL REFERENCES teacher_profiles(user_id) ON DELETE CASCADE,
  subject_id      uuid NOT NULL REFERENCES subjects(id)              ON DELETE RESTRICT,
  PRIMARY KEY (teacher_user_id, subject_id)
);
CREATE INDEX idx_teacher_profile_subjects_subject ON teacher_profile_subjects (subject_id);

ALTER TABLE product_levels           ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_subjects         ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_soft_skills      ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_profile_levels   ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_profile_subjects ENABLE ROW LEVEL SECURITY;

-- Datos existentes: el nivel y la materia únicos de v1 pasan a la selección múltiple.
INSERT INTO teacher_profile_levels (teacher_user_id, level_id)
SELECT user_id, level_id FROM teacher_profiles WHERE level_id IS NOT NULL;

INSERT INTO teacher_profile_subjects (teacher_user_id, subject_id)
SELECT user_id, subject_id FROM teacher_profiles WHERE subject_id IS NOT NULL;
