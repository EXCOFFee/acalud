-- ════════════════════════════════════════════════════════════════════════════
--  0051 · Cuenta activa y bloqueo por IP                 (v2: CU-02 A3, A4; V69, V70)
-- ════════════════════════════════════════════════════════════════════════════
--   · users.is_active: el CU-02 rechaza el ingreso de una cuenta desactivada (A4). Todas las
--     cuentas existentes quedan activas. Por ahora ninguna pantalla desactiva cuentas: se hace
--     por SQL hasta que un CU lo pida. Una cuenta desactivada tampoco puede usar sesiones ya abiertas.
--   · idx_login_attempts_ip: el bloqueo de A3 cuenta también los fallos por dirección IP (V69).
ALTER TABLE users ADD COLUMN is_active boolean NOT NULL DEFAULT true;

CREATE INDEX idx_login_attempts_ip ON login_attempts (ip_address, attempted_at DESC);
