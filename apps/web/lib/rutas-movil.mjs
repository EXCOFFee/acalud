// @ts-check

/**
 * ADR-006 / RN-01 (V99) · Pantallas que viajan dentro de la APK «Acalud Ludoteca» (Módulo B).
 *
 * Una sola lista para dos usos: el guarda de rutas en tiempo de ejecución (`components/guarda-movil`)
 * y la poda del export estático (`scripts/podar-movil.mjs`), que borra del paquete todo lo demás.
 * Así la tienda (catálogo, carrito, checkout, cuenta B2C) y el Backoffice no quedan en el binario.
 *
 * Quedan afuera a propósito: el cuestionario del PI y el dashboard completo (CU-25 / CU-28: solo
 * web), el registro (la APK es para cuentas B2B ya existentes, CU-02 A8) y las pantallas que se
 * abren desde un correo (verificar, confirmar), que van al navegador.
 */
export const RUTAS_MOVIL = Object.freeze([
  '/',
  '/app',
  '/app/escanear',
  '/login',
  '/recuperar',
  '/restablecer',
  '/invitaciones',
  '/mis-sesiones',
  '/institucion/ludoteca',
  '/institucion/ludoteca/prestamos',
  '/institucion/ludoteca/servicios',
  '/institucion/ludoteca/servicios/nueva',
  '/institucion/ludoteca/sesiones/nueva',
  '/privacidad',
  '/terminos',
]);

/**
 * Ruta normalizada: sin query ni hash, sin barra final y sin la extensión `.html` del export.
 * @param {string} ruta
 * @returns {string}
 */
export function normalizarRuta(ruta) {
  let r = ruta.split(/[?#]/)[0] ?? '';
  if (r.endsWith('.html')) r = r.slice(0, -'.html'.length);
  if (r.endsWith('/index')) r = r.slice(0, -'/index'.length);
  if (r.length > 1 && r.endsWith('/')) r = r.slice(0, -1);
  return r === '' ? '/' : r;
}

/**
 * ¿Esta pantalla va en la APK?
 * @param {string} ruta
 * @returns {boolean}
 */
export function rutaPermitidaEnMovil(ruta) {
  return RUTAS_MOVIL.includes(normalizarRuta(ruta));
}
