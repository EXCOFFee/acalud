-- ════════════════════════════════════════════════════════════════════════════
--  0032 · Módulo de origen en la auditoría             (v2: audit_logs.module citado en los CU)
-- ════════════════════════════════════════════════════════════════════════════
-- Fase 2 v2, estrategia aditiva (ver 0022). Los CU v2 registran cada evento con su módulo
-- (ej. CU-18: module = 'b2b', entity_name = 'subscriptions'). audit_log (v1) no lo tiene:
-- se agrega NULLABLE porque los eventos v1 ya registrados no lo informan.
-- El renombre audit_log → audit_logs y entity_type → entity_name queda para cuando el código de
-- auditoría se adapte (no es aditivo). audit_log sigue append-only (trigger de 0001 y permisos
-- de 0020): agregar una columna no cambia eso.

ALTER TABLE audit_log
  ADD COLUMN module varchar(20),
  ADD CONSTRAINT ck_audit_log_module CHECK (module IS NULL OR module IN ('auth', 'b2c', 'b2b', 'backoffice'));
-- Sin índice nuevo: idx_audit_entity (entity_type, entity_id) de v1 ya cubre las consultas por entidad.
