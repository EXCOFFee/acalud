-- ════════════════════════════════════════════════════════════════════════════
--  0034 · institutional_teachers → institution_members              (v2: CU-21, RN-21.1, RN-21.4)
-- ════════════════════════════════════════════════════════════════════════════
-- Paso de "contraer" (ver 0022/0033), junto con el código que se adapta en la misma unidad.
-- Sin cambio de comportamiento: solo se alinean nombres y valores con los CU v2 (decisión V11:
-- valores literales de los CU).
--
--   · Tabla:   institutional_teachers → institution_members.
--   · Rol:     is_admin (boolean) → role ('encargado' | 'docente'). DEFAULT 'docente' porque
--              CU-21 paso 5 dice "Docente por defecto".
--   · Estado:  enum membership_status (invited, active, unlinked, expired) → varchar + CHECK
--              ('invited', 'active', 'revoked'). 'unlinked' y 'expired' pasan a 'revoked':
--              v2 no tiene otro estado de baja (RN-21.4: la revocación es lógica).
--   · unlinked_at → revoked_at.
--   · Se CONSERVAN invited_email e invitation_token_hash (no están en el esquema v2): la
--     decisión V8 guarda la invitación a un correo sin cuenta hasta que la persona se registra,
--     por eso user_id sigue admitiendo NULL mientras la membresía esté 'invited'.
-- Las FK de otras tablas (institutional_teacher_id, assigned_by, revoked_by, *_member_id)
-- siguen apuntando a la tabla renombrada: PostgreSQL las conserva al renombrar.

ALTER TABLE institutional_teachers RENAME TO institution_members;

-- ── role ──
ALTER TABLE institution_members ADD COLUMN role varchar(20) NOT NULL DEFAULT 'docente';
UPDATE institution_members SET role = CASE WHEN is_admin THEN 'encargado' ELSE 'docente' END;
ALTER TABLE institution_members
  ADD CONSTRAINT ck_institution_members_role CHECK (role IN ('encargado', 'docente'));
ALTER TABLE institution_members DROP COLUMN is_admin;

-- ── status ── (el índice parcial depende del enum: se recrea con los valores nuevos)
DROP INDEX uq_institutional_teachers_active_email;
ALTER TABLE institution_members ALTER COLUMN status DROP DEFAULT;
ALTER TABLE institution_members ALTER COLUMN status TYPE varchar(20)
  USING (CASE status::text WHEN 'unlinked' THEN 'revoked' WHEN 'expired' THEN 'revoked' ELSE status::text END);
ALTER TABLE institution_members ALTER COLUMN status SET DEFAULT 'invited';
ALTER TABLE institution_members
  ADD CONSTRAINT ck_institution_members_status CHECK (status IN ('invited', 'active', 'revoked'));
ALTER TABLE institution_members RENAME COLUMN unlinked_at TO revoked_at;

-- Una sola membresía vigente por (institución, correo invitado): cubre las invitaciones a
-- correos sin cuenta (V8). Para las que tienen cuenta rige uq_institution_user (RN-21.1).
CREATE UNIQUE INDEX uq_institution_members_vigente_email
  ON institution_members (institution_id, lower(invited_email))
  WHERE status IN ('invited', 'active');

DROP TYPE membership_status;
DROP TYPE membership_role; -- sin uso desde 0014 (reemplazado por is_admin)

-- ── nombres de restricciones e índices ──
ALTER TABLE institution_members RENAME CONSTRAINT institutional_teachers_pkey TO institution_members_pkey;
ALTER TABLE institution_members
  RENAME CONSTRAINT institutional_teachers_institution_id_fkey TO institution_members_institution_id_fkey;
ALTER TABLE institution_members
  RENAME CONSTRAINT institutional_teachers_user_id_fkey TO institution_members_user_id_fkey;
-- v2: idx_institution_members_user (user_id, status) — consulta "mis escuelas vigentes".
DROP INDEX idx_institutional_teachers_user;
CREATE INDEX idx_institution_members_user ON institution_members (user_id, status);
