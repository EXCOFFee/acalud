// V120 · Carga los datos de demostración (ver demo/datos-demo.mjs).
//
// Uso (desde la raíz del repo):
//   DIRECT_URL=postgres://… SEED_DEMO_PASSWORD='…' pnpm --filter @acalud/api seed:demo
//   Contra una base que no sea localhost exige además --confirmar-produccion.
//
// Nunca imprime la URL ni la contraseña: solo conteos. Todo va en una transacción: o se carga entero o nada.
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { CUENTAS, hayDemo, sembrarDemo } from './demo/datos-demo.mjs';
import { conexion } from './demo/conexion.mjs';

const contrasena = process.env.SEED_DEMO_PASSWORD ?? '';
if (contrasena.length < 12) {
  console.error('Definí SEED_DEMO_PASSWORD con al menos 12 caracteres (la contraseña de todas las cuentas demo).');
  process.exit(1);
}
const { config, esLocal } = conexion();
if (!esLocal && !process.argv.includes('--confirmar-produccion')) {
  console.error('La base no es local. Si de verdad querés cargar los datos demo ahí, repetí con --confirmar-produccion.');
  process.exit(1);
}

const client = new pg.Client(config);
await client.connect();
try {
  if (await hayDemo(client)) {
    console.error('Ya hay datos demo cargados. Para recargarlos, corré primero: pnpm --filter @acalud/api seed:demo:limpiar');
    process.exitCode = 1;
  } else {
    const hashContrasena = await hash(contrasena);
    await client.query('BEGIN');
    const conteo = await sembrarDemo(client, { hashContrasena });
    await client.query('COMMIT');
    console.log(`Datos demo cargados en la base ${esLocal ? 'local' : 'remota'}:`);
    for (const [tabla, n] of Object.entries(conteo)) console.log(`  ${tabla.padEnd(24)} ${n}`);

    const salida = process.env.SEED_DEMO_SALIDA ?? join(homedir(), 'Documents', 'Acalud', 'cuentas-demo.md');
    await mkdir(dirname(salida), { recursive: true });
    await writeFile(salida, archivoDeCuentas(esLocal), 'utf8');
    console.log(`\nLas cuentas y qué probar con cada una quedaron en: ${salida}`);
  }
} catch (e) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(`No se cargó nada (rollback): ${e.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}

function archivoDeCuentas(local) {
  const hoy = new Date().toISOString().slice(0, 10);
  return [
    `# Acalud · cuentas de demostración (${local ? 'base local' : 'producción'}, ${hoy})`,
    '',
    'Todas usan la contraseña que se definió en `SEED_DEMO_PASSWORD` al correr el seed: no se guarda en este archivo.',
    'El dominio `@demo.acalud.test` está reservado (RFC 6761): el sistema no les manda correos (V119).',
    '',
    '| Correo | Rol | Para probar |',
    '|---|---|---|',
    ...CUENTAS.map((c) => `| ${c.email} | ${c.rol === 'admin' ? 'Administrador' : 'Usuario'} | ${c.uso} |`),
    '',
    'Para borrar todo lo demo: `pnpm --filter @acalud/api seed:demo:limpiar` (con la misma DIRECT_URL).',
    '',
  ].join('\n');
}
