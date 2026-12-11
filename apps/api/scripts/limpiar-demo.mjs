// V120 · Borra los datos de demostración que cargó seed-demo.mjs (todo en una transacción).
//
// Uso: DIRECT_URL=postgres://… pnpm --filter @acalud/api seed:demo:limpiar [--confirmar-produccion]
import pg from 'pg';
import { limpiarDemo } from './demo/datos-demo.mjs';
import { conexion } from './demo/conexion.mjs';

const { config, esLocal } = conexion();
if (!esLocal && !process.argv.includes('--confirmar-produccion')) {
  console.error('La base no es local. Si de verdad querés borrar los datos demo ahí, repetí con --confirmar-produccion.');
  process.exit(1);
}

const client = new pg.Client(config);
await client.connect();
try {
  await client.query('BEGIN');
  const r = await limpiarDemo(client);
  await client.query('COMMIT');
  console.log(`Datos demo borrados de la base ${esLocal ? 'local' : 'remota'}:`);
  for (const [tabla, n] of Object.entries(r)) console.log(`  ${tabla.padEnd(24)} ${n}`);
  if (r.products_desactivados > 0) {
    console.log('\nAlgunos juegos demo quedaron desactivados (no borrados) porque tienen ventas o movimientos de kardex, que son append-only.');
  }
} catch (e) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(`No se borró nada (rollback): ${e.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
