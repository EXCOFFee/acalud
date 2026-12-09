// @ts-check
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * V107 (auditoría 09/12/2026, A-2 y M-5) · Content-Security-Policy del export estático.
 *
 * Next con `output: 'export'` deja en cada página varios <script> en línea (el tema y los
 * `self.__next_f.push(...)` de React). Sin servidor no hay nonces, así que después de `next build`
 * se calcula el SHA-256 de cada script en línea de CADA página y se escribe su CSP en un
 * <meta http-equiv> al principio del <head>, antes de cualquier script. Un script inyectado que no
 * esté en la lista no corre.
 *
 * La navegación interna de Next no agrega scripts en línea (pide el `.txt` de la página con fetch y
 * los chunks desde /_next, cubiertos por 'self'), así que la CSP de la primera página alcanza.
 *
 * `frame-ancestors` no funciona en un <meta>: va como cabecera en vercel.json, junto con las demás.
 *
 * APK (`movil: true`): Capacitor mete su puente JS con addDocumentStartJavaScript, que la CSP no
 * bloquea; pero si el WebView del teléfono no lo soporta, lo inserta como <script> en línea en cada
 * HTML (JSInjector) y una CSP con hashes lo bloquearía: la app quedaría sin plugins (sin Keystore,
 * sin login). Por eso en la APK los scripts quedan en 'self' 'unsafe-inline' y lo que se cierra es
 * a dónde puede conectarse (`connect-src` = la API), `object-src` y `base-uri`.
 */

/** Cuerpo de cada <script> en línea (sin `src`), tal como lo hashea el navegador. */
export function scriptsEnLinea(html) {
  const cuerpos = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\ssrc\s*=/i.test(m[1])) continue;
    cuerpos.push(m[2]);
  }
  return cuerpos;
}

export function hashDe(cuerpo) {
  return `'sha256-${createHash('sha256').update(cuerpo, 'utf8').digest('base64')}'`;
}

/**
 * @param {string[]} hashes
 * @param {{ movil?: boolean, api?: string }} [op]
 */
export function politica(hashes, op = {}) {
  const scripts = op.movil ? "'self' 'unsafe-inline'" : ["'self'", ...new Set(hashes)].join(' ');
  const conectar = ["'self'", op.api].filter(Boolean).join(' ');
  return [
    "default-src 'self'",
    `script-src ${scripts}`,
    // React deja atributos style="" en el HTML prerenderizado: sin 'unsafe-inline' se pierden estilos.
    "style-src 'self' 'unsafe-inline'",
    // Las imágenes de los juegos vienen del almacenamiento (otro dominio, https); los QR, en data:.
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    `connect-src ${conectar}`,
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

const META = /<meta http-equiv="Content-Security-Policy"[^>]*>/i;

/**
 * Inserta (o reemplaza) la meta CSP de una página. Va justo después de <head ...> para quedar
 * antes del primer script.
 * @param {string} html
 * @param {{ movil?: boolean, api?: string }} [op]
 */
export function conCsp(html, op = {}) {
  const sinMeta = html.replace(META, '');
  const meta = `<meta http-equiv="Content-Security-Policy" content="${politica(scriptsEnLinea(sinMeta).map(hashDe), op)}"/>`;
  const head = /<head\b[^>]*>/i.exec(sinMeta);
  if (head === null) throw new Error('página sin <head>: no se puede poner la CSP');
  const fin = head.index + head[0].length;
  return sinMeta.slice(0, fin) + meta + sinMeta.slice(fin);
}

function* paginas(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) yield* paginas(p);
    else if (n.endsWith('.html')) yield p;
  }
}

/**
 * @param {string} out carpeta del export
 * @param {{ movil?: boolean, api?: string }} [op]
 */
export function aplicarCsp(out, op = {}) {
  let n = 0;
  for (const p of paginas(out)) {
    writeFileSync(p, conCsp(readFileSync(p, 'utf8'), op));
    n += 1;
  }
  return n;
}

// `node scripts/csp.mjs [out]` (build web; la APK lo llama desde build-movil.mjs).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'out');
  console.log(`🔒 CSP con hashes en ${aplicarCsp(out)} páginas`);
}
