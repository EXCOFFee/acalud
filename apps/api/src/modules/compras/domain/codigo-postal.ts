/** CU-11 A1: texto literal cuando el código postal no tiene un formato argentino válido. */
export const MENSAJE_CODIGO_POSTAL_INVALIDO = 'Ingresá un código postal argentino válido (ej.: 1856 o C1425).';

/**
 * CU-11 paso 3 (decisión V47): se aceptan los tres formatos argentinos —4 dígitos (1856), letra +
 * 4 dígitos (C1425) y CPA de 8 caracteres (B1856ABC)—, sin importar mayúsculas. El cotizador
 * trabaja con la parte numérica de 4 dígitos. Devuelve `null` si el formato no es válido.
 */
export function normalizarCodigoPostal(texto: string): string | null {
  // 1856 | C1425 | B1856ABC  (la letra inicial es la provincia; las tres finales, la cara de la manzana)
  const m = /^(?:\d{4}|[A-Za-z](\d{4})(?:[A-Za-z]{3})?)$/.exec(texto.trim());
  if (m === null) return null;
  return m[1] ?? texto.trim();
}
