/**
 * V119 · Destinos que nunca son una casilla real (RFC 2606 y RFC 6761).
 *
 * Los TLD `.test`, `.example`, `.invalid` y `.localhost` y los dominios `example.com/.net/.org` están
 * reservados para pruebas y documentación. Las cuentas de prueba y de demostración de Acalud usan
 * `@acalud.test` y `@demo.acalud.test`: mandarles un correo solo genera un rebote y gasta la cuota
 * del proveedor, así que el worker del outbox los descarta sin llamarlo.
 */
const TLD_RESERVADOS = new Set(['test', 'example', 'invalid', 'localhost']);
const DOMINIOS_DE_EJEMPLO = ['example.com', 'example.net', 'example.org'];

export const MOTIVO_DESTINO_RESERVADO = 'No se envía: el destino usa un dominio reservado para pruebas (RFC 2606 / RFC 6761).';

export function esDestinoReservado(email: string): boolean {
  const arroba = email.lastIndexOf('@');
  if (arroba < 0) return false;
  const dominio = email
    .slice(arroba + 1)
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  if (dominio.length === 0) return false;
  if (DOMINIOS_DE_EJEMPLO.some((d) => dominio === d || dominio.endsWith(`.${d}`))) return true;
  return TLD_RESERVADOS.has(dominio.slice(dominio.lastIndexOf('.') + 1));
}
