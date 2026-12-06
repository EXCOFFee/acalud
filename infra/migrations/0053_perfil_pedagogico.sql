-- ════════════════════════════════════════════════════════════════════════════
--  0053 · Perfil pedagógico v2                              (v2: CU-05; V81, V82)
-- ════════════════════════════════════════════════════════════════════════════
--   · teacher_profiles.email_notifications pasa a notify_offers (opt-in explícito, RN-05.4; sigue
--     naciendo en FALSE).
--   · Se retiran level_id, subject_id y school_name. El nivel y la materia únicos de v1 ya se habían
--     copiado a teacher_profile_levels / teacher_profile_subjects en la 0023 (selección múltiple), y
--     la escuela escrita a mano desaparece por RN-05.1: la pertenencia real a una escuela vive solo
--     en institution_members. En producción había un único perfil, con una escuela de prueba.
ALTER TABLE teacher_profiles RENAME COLUMN email_notifications TO notify_offers;
ALTER TABLE teacher_profiles DROP COLUMN level_id;
ALTER TABLE teacher_profiles DROP COLUMN subject_id;
ALTER TABLE teacher_profiles DROP COLUMN school_name;
