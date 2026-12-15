/**
 * V140 · El Reply-To viene de lo que escribió un visitante y termina en una cabecera del email.
 * Solo se acepta una dirección simple: sin espacios ni saltos de línea (inyección de cabeceras) ni
 * separadores que la conviertan en una lista o en un nombre visible.
 */
const DIRECCION_SIMPLE = /^[^\s<>()",;:\\@]+@[^\s<>()",;:\\@]+\.[^\s<>()",;:\\@]+$/;

export function responderASeguro(valor: string | null | undefined): string | undefined {
  if (typeof valor !== 'string') return undefined;
  return valor.length <= 254 && DIRECCION_SIMPLE.test(valor) ? valor : undefined;
}
