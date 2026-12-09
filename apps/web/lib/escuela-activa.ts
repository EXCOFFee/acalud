/**
 * RFM-01 (V101) · Escuela activa de la APK. Quien trabaja en más de una escuela la elige en el
 * inicio y la app la recuerda entre aperturas, para que la barra inferior y los accesos abran
 * siempre la ludoteca correcta. Es solo un id de institución: no es un secreto ni da acceso (cada
 * pedido lo vuelve a validar el servidor contra la membresía), por eso alcanza con localStorage.
 */

const CLAVE = 'acalud_escuela';
/** Evento para que la barra inferior se entere del cambio sin recargar. */
export const EVENTO_ESCUELA = 'acalud:escuela';

/**
 * Qué escuela mostrar: la pedida en la URL si es una de las propias; si no, la recordada; si no,
 * la primera. Un id ajeno (de otra cuenta que usó el mismo teléfono, o escrito a mano) se ignora.
 */
export function elegirEscuela(propias: readonly string[], pedida: string | null, recordada: string | null): string | null {
  if (pedida !== null && propias.includes(pedida)) return pedida;
  if (recordada !== null && propias.includes(recordada)) return recordada;
  return propias[0] ?? null;
}

export function escuelaRecordada(): string | null {
  try {
    return localStorage.getItem(CLAVE);
  } catch {
    return null;
  }
}

export function recordarEscuela(id: string): void {
  try {
    localStorage.setItem(CLAVE, id);
  } catch {
    /* sin localStorage: vale solo mientras la pantalla siga abierta */
  }
  window.dispatchEvent(new Event(EVENTO_ESCUELA));
}

/** Ruta con `?institucion=` cuando hay una escuela elegida. */
export function conEscuela(ruta: string, escuela: string | null): string {
  return escuela ? `${ruta}?institucion=${encodeURIComponent(escuela)}` : ruta;
}
