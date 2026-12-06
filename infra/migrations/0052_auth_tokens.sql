-- ════════════════════════════════════════════════════════════════════════════
--  0052 · user_tokens pasa a auth_tokens                  (v2: CU-04; V77)
-- ════════════════════════════════════════════════════════════════════════════
--   Solo cambian nombres, al modelo v2: tabla `auth_tokens`, columna `token_type` (era `purpose`) y
--   `target_email` (era `payload`: el correo nuevo de un cambio de correo, NULL en los demás).
--   Los tipos del enum ya eran `email_verification`, `password_reset` y `email_change`. Los datos,
--   los índices, las restricciones y los permisos de `acalud_app` se conservan.
ALTER TABLE user_tokens RENAME TO auth_tokens;
ALTER TABLE auth_tokens RENAME COLUMN purpose TO token_type;
ALTER TABLE auth_tokens RENAME COLUMN payload TO target_email;

ALTER TABLE auth_tokens RENAME CONSTRAINT user_tokens_pkey TO auth_tokens_pkey;
ALTER TABLE auth_tokens RENAME CONSTRAINT user_tokens_user_id_fkey TO auth_tokens_user_id_fkey;
ALTER TABLE auth_tokens RENAME CONSTRAINT uq_user_tokens_hash TO uq_auth_tokens_hash;
ALTER INDEX idx_user_tokens_user RENAME TO idx_auth_tokens_user;
ALTER INDEX idx_user_tokens_expires RENAME TO idx_auth_tokens_expires;
ALTER INDEX uq_user_tokens_active RENAME TO uq_auth_tokens_active;
