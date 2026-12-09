// @ts-check
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { RUTAS_MOVIL, rutaPermitidaEnMovil } from '../lib/rutas-movil.mjs';

/**
 * ADR-006 / RN-01 (V99) · Poda del export estático para la APK: borra de `out/` todas las páginas
 * que no son del Módulo B (HTML, carga RSC `.txt` y los chunks JS propios de cada página), así la
 * tienda y el Backoffice no quedan dentro del binario. Lo que necesita cualquier página (layouts
 * de las rutas que quedan, chunks compartidos, fuentes, 404) se conserva.
 */

/** Páginas internas de Next que siempre quedan. */
const INTERNAS = new Set(['/404', '/_not-found', '/index']);

/** @param {string} dir @returns {string[]} */
function archivos(dir) {
  /** @type {string[]} */
  const lista = [];
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) lista.push(...archivos(ruta));
    else lista.push(ruta);
  }
  return lista;
}

/** @param {string} dir */
function borrarCarpetasVacias(dir) {
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) borrarCarpetasVacias(ruta);
  }
  if (readdirSync(dir).length === 0) rmSync(dir, { recursive: true });
}

/** `a/b/c` → `/a/b/c` con barras normales. @param {string} r */
const aRuta = (r) => `/${r.split(sep).join('/')}`;

/** ¿Alguna ruta permitida vive debajo de este prefijo (o es él)? @param {string} prefijo */
const tieneRutaPermitidaDebajo = (prefijo) => prefijo === '/' || RUTAS_MOVIL.some((r) => r === prefijo || r.startsWith(`${prefijo}/`));

/**
 * @param {string} out carpeta del export (`out/`)
 * @returns {{ borrados: string[] }}
 */
export function podarExport(out) {
  /** @type {string[]} */
  const borrados = [];
  const borrar = (/** @type {string} */ archivo) => {
    rmSync(archivo);
    borrados.push(relative(out, archivo).split(sep).join('/'));
  };

  // 1) Páginas: `catalogo.html`, `catalogo.txt`, `catalogo/juego.html`, …
  for (const archivo of archivos(out)) {
    const rel = relative(out, archivo);
    if (rel.startsWith(`_next${sep}`)) continue;
    const m = /^(.*)\.(html|txt)$/.exec(rel);
    if (m === null || m[1] === undefined) continue;
    const ruta = aRuta(m[1]);
    if (INTERNAS.has(ruta) || rutaPermitidaEnMovil(ruta)) continue;
    borrar(archivo);
  }

  // 2) Chunks propios de cada página: `_next/static/chunks/app/<ruta>/page-*.js`. Los layouts y
  //    demás archivos de una carpeta se conservan si alguna ruta permitida cuelga de ella.
  const chunks = join(out, '_next', 'static', 'chunks', 'app');
  if (existsSync(chunks)) {
    for (const archivo of archivos(chunks)) {
      const rel = relative(chunks, archivo);
      const partes = rel.split(sep);
      const nombre = partes.pop() ?? '';
      const carpeta = partes.length === 0 ? '/' : aRuta(partes.join(sep));
      if (carpeta === '/_not-found' || carpeta.startsWith('/_')) continue;
      const esPagina = nombre.startsWith('page-');
      const queda = esPagina ? rutaPermitidaEnMovil(carpeta) : tieneRutaPermitidaDebajo(carpeta);
      if (!queda) borrar(archivo);
    }
  }

  borrarCarpetasVacias(out);
  return { borrados };
}

/** Prefijos que nunca pueden quedar en el paquete móvil (verificación final del build). */
export const PROHIBIDOS_EN_MOVIL = ['/catalogo', '/carrito', '/checkout', '/cuenta', '/admin', '/registro', '/editoriales', '/elegir-contexto', '/institucion/dashboard', '/institucion/ludoteca/cuestionario'];

/**
 * Lista las rutas de páginas que quedaron en `out/` y las que violan la lista prohibida.
 * @param {string} out
 */
export function auditarExport(out) {
  const paginas = archivos(out)
    .map((a) => relative(out, a))
    .filter((r) => !r.startsWith(`_next${sep}`) && r.endsWith('.html'))
    .map((r) => aRuta(r.slice(0, -'.html'.length)));
  const chunks = join(out, '_next', 'static', 'chunks', 'app');
  const carpetasChunks = existsSync(chunks) ? archivos(chunks).map((a) => aRuta(relative(chunks, a))) : [];
  const violan = [...paginas, ...carpetasChunks].filter((r) => PROHIBIDOS_EN_MOVIL.some((p) => r === p || r.startsWith(`${p}/`)));
  return { paginas: paginas.sort(), violan };
}
