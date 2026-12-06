-- ════════════════════════════════════════════════════════════════════════════
--  0050 · Rol base de la cuenta: 'docente' → 'buyer'      (v2: CU-01, RN-01.1)
-- ════════════════════════════════════════════════════════════════════════════
-- El CU-01 v2 crea toda cuenta pública con global_role = 'buyer' (comprador/docente). El valor
-- 'docente' del enum user_role era el mismo concepto con otro nombre. RENAME VALUE no reescribe
-- filas: las cuentas existentes y el DEFAULT de la columna pasan solos al nombre nuevo.
-- (El rol de membresía de institution_members es otra cosa y no se toca.)
ALTER TYPE user_role RENAME VALUE 'docente' TO 'buyer';
