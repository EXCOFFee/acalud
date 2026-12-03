/**
 * CU-16 A3 (v2): CUIT válido = 11 dígitos (con o sin guiones, formato XX-XXXXXXXX-X) cuyo último
 * dígito coincide con el verificador módulo 11 de AFIP/ARCA.
 *
 * Algoritmo: se multiplican los 10 primeros dígitos por 5,4,3,2,7,6,5,4,3,2 y se suman.
 * verificador = 11 - (suma % 11); si da 11 es 0, y si da 10 el CUIT no es válido.
 */
const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2] as const;

/** Quita guiones y espacios. No valida. */
export function normalizarCuit(valor: string): string {
  return valor.replace(/[\s-]/g, '');
}

export function esCuitValido(valor: string): boolean {
  const cuit = normalizarCuit(valor);
  if (!/^\d{11}$/.test(cuit)) return false;
  const digitos = [...cuit].map(Number);
  const suma = PESOS.reduce((acc, peso, i) => acc + peso * digitos[i]!, 0);
  const resto = 11 - (suma % 11);
  if (resto === 10) return false;
  const verificador = resto === 11 ? 0 : resto;
  return verificador === digitos[10];
}
