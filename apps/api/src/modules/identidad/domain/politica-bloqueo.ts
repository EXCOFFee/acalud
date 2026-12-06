/**
 * Política de bloqueo por fuerza bruta (CU-02 v2 A3, V69).
 *
 *  · Por correo: 5 intentos fallidos en 15 minutos bloquean ese correo (el ejemplo del CU).
 *  · Por IP: 30 fallos en 15 minutos bloquean esa dirección. El tope es alto a propósito: muchas
 *    escuelas salen a internet por una sola IP y no deben quedar todas afuera por un docente.
 *
 * El estado NO se guarda en la fila del usuario: se calcula contando los intentos fallidos
 * recientes en `login_attempts` (decisión Δ3), que además deja el rastro de dirección y frecuencia.
 */
export const UMBRAL_INTENTOS_FALLIDOS = 5;
export const UMBRAL_FALLOS_POR_IP = 30;
export const VENTANA_BLOQUEO_MS = 15 * 60 * 1000;

export type ResultadoIntento = 'success' | 'failed';

/** Instante desde el cual cuentan los intentos fallidos para el bloqueo. */
export function ventanaDesde(ahora: Date): Date {
  return new Date(ahora.getTime() - VENTANA_BLOQUEO_MS);
}

/** ¿La cantidad de fallos recientes de un correo alcanza el umbral que bloquea el ingreso? */
export function estaBloqueadoPorIntentos(fallosRecientes: number): boolean {
  return fallosRecientes >= UMBRAL_INTENTOS_FALLIDOS;
}

/** ¿La cantidad de fallos recientes desde una IP alcanza su umbral? */
export function ipBloqueada(fallosRecientes: number): boolean {
  return fallosRecientes >= UMBRAL_FALLOS_POR_IP;
}
