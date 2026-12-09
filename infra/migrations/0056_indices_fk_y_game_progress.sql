-- ════════════════════════════════════════════════════════════════════════════
--  0056 · Índices en claves foráneas y retiro de game_progress            (V114)
-- ════════════════════════════════════════════════════════════════════════════
-- Auditoría del 09/12/2026, B-1 y B-2. La prueba `indices-fk.integration.spec.ts` exige desde
-- ahora que toda FK de `public` tenga un índice que la empiece.
--
-- Postgres no indexa solo las FK. Sin índice, un JOIN por la columna y cada borrado del padre
-- (CASCADE, SET NULL o RESTRICT, que igual tiene que buscar hijos) recorren la tabla hija entera.
-- Tablas chicas: `CREATE INDEX` común (el migrador corre cada archivo en una transacción, donde
-- `CONCURRENTLY` no está permitido); el bloqueo de escritura dura milisegundos.

-- ── 1 · B-1 · FK sin índice ─────────────────────────────────────────────────
-- Línea de carrito → producto (ON DELETE RESTRICT: borrar un producto busca líneas que lo usen).
CREATE INDEX IF NOT EXISTS idx_cart_items_product ON cart_items (product_id);

-- Favoritos: por la regla XOR (RN-09.2) cada fila tiene solo una de las dos columnas; los índices
-- parciales guardan solo las filas que la usan, y Postgres los usa para `col = $1`.
CREATE INDEX IF NOT EXISTS idx_favorites_product ON favorites (product_id) WHERE product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_favorites_editorial ON favorites (editorial_partner_id) WHERE editorial_partner_id IS NOT NULL;

-- Orden → carrito que la originó (ON DELETE SET NULL; la mayoría de las órdenes viejas lo tienen nulo).
CREATE INDEX IF NOT EXISTS idx_orders_cart ON orders (cart_id) WHERE cart_id IS NOT NULL;

-- ── 2 · B-2 · game_progress ─────────────────────────────────────────────────
-- Tabla de v1 (CU-07 "Probar demo registrado", creada en 0006). Las demos se retiraron en 0055
-- (V93) y esta quedó afuera: ningún CU de v2 ni ninguna línea de código la usa. Se borra solo si
-- está vacía; si tuviera filas, la migración no falla (correría al arrancar la API en Render y la
-- dejaría caída): avisa y la conserva para decidir a mano.
DO $$
BEGIN
  IF to_regclass('public.game_progress') IS NULL THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM game_progress) THEN
    RAISE NOTICE 'game_progress tiene filas: se conserva (revisar a mano antes de retirarla).';
    -- Igual se indexa su FK, para que la prueba de índices siga valiendo.
    CREATE INDEX IF NOT EXISTS idx_progress_product ON game_progress (product_id);
  ELSE
    DROP TABLE game_progress;
  END IF;
END
$$;
