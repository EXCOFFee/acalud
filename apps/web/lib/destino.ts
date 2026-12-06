import type { ContextoCuenta } from '@/lib/api';

/**
 * CU-02 RN-02.3 · Solo se acepta una ruta de retorno interna: empieza con una sola barra, sin
 * `//` ni `\` (que el navegador lee como otro dominio) y sin volver a las pantallas de ingreso.
 */
export function volverSeguro(crudo: string | null): string | null {
  if (crudo === null || !crudo.startsWith('/') || crudo.startsWith('//') || crudo.includes(String.fromCharCode(92))) return null; // 92 = barra invertida
  try {
    const url = new URL(crudo, 'https://acalud.invalid');
    if (url.origin !== 'https://acalud.invalid') return null;
    if (['/login', '/registro'].some((p) => url.pathname === p || url.pathname.startsWith(`${p}/`))) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/** La ruta de retorno pedida en la URL actual (`?volver=`), ya validada. */
export function volverDeLaUrl(): string | null {
  return volverSeguro(new URLSearchParams(window.location.search).get('volver'));
}

/**
 * CU-02 paso 10 · Prioridad de destino tras ingresar:
 *  1. admin → Backoffice (RN-02.4: solo admite volver a una ruta del propio Backoffice).
 *  2. ruta de retorno válida.
 *  3. con escuelas o invitaciones → selector de contexto (Ludoteca/s o Tienda).
 *  4. comprador B2C → catálogo.
 */
export function destinoTrasIngreso(contexto: ContextoCuenta, volver: string | null): string {
  if (contexto.es_admin) return volver !== null && volver.startsWith('/admin') ? volver : '/admin';
  if (volver !== null) return volver;
  if (contexto.escuelas.length > 0 || contexto.invitaciones_pendientes > 0) return '/elegir-contexto';
  return '/catalogo';
}
