// @ts-check
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aplicarCsp } from './csp.mjs';
import { auditarExport, podarExport } from './podar-movil.mjs';

/**
 * ADR-006 (V99) · `pnpm build:mobile`: arma el paquete de la APK «Acalud Ludoteca».
 *  1. `next build` con NEXT_PUBLIC_BUILD_TARGET=mobile y la API de producción (o la que se pase en
 *     NEXT_PUBLIC_API_BASE, por ejemplo para probar contra una API local).
 *  2. Poda de `out/`: solo quedan las pantallas del Módulo B (lib/rutas-movil.mjs).
 *  3. Auditoría: si queda algo de la tienda o del Backoffice, el build falla.
 *  4. CSP en cada página (V107, scripts/csp.mjs): conexiones solo a la API.
 * Después, `pnpm apk:sync` copia `out/` al proyecto Android (`cap sync android`).
 */
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(raiz, 'out');
const next = createRequire(import.meta.url).resolve('next/dist/bin/next');

const env = {
  ...process.env,
  NEXT_PUBLIC_BUILD_TARGET: 'mobile',
  // `--api-local`: rutas relativas (/api/v1), para las pruebas E2E del build móvil con la API local.
  NEXT_PUBLIC_API_BASE: process.argv.includes('--api-local') ? '' : (process.env.NEXT_PUBLIC_API_BASE ?? 'https://acalud-api.onrender.com'),
};
console.log(`▶ next build (móvil) contra ${env.NEXT_PUBLIC_API_BASE || 'la API del mismo origen'}`);
const build = spawnSync(process.execPath, [next, 'build'], { cwd: raiz, env, stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);

const { borrados } = podarExport(out);
console.log(`✂ poda: ${borrados.length} archivos fuera del paquete móvil`);

const { paginas, violan } = auditarExport(out);
console.log(`✔ pantallas en la APK (${paginas.length}): ${paginas.join(' ')}`);
if (violan.length > 0) {
  console.error(`✖ quedaron pantallas que no van en la APK: ${violan.join(' ')}`);
  process.exit(1);
}

const conCsp = aplicarCsp(out, { movil: true, api: env.NEXT_PUBLIC_API_BASE || undefined });
console.log(`🔒 CSP en ${conCsp} páginas (connect-src: ${env.NEXT_PUBLIC_API_BASE || 'mismo origen'})`);
