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

/**
 * V148: por qué no es válido, para dar un mensaje que sirva. `formato` = no son 11 dígitos
 * (con o sin guiones); `verificador` = son 11 dígitos pero el último no coincide con la cuenta.
 */
export function motivoCuitInvalido(valor: string): 'formato' | 'verificador' | null {
  if (!/^\d{11}$/.test(normalizarCuit(valor))) return 'formato';
  return esCuitValido(valor) ? null : 'verificador';
}

/**
 * Mensajes de CU-16 A3. El ejemplo tiene que ser un CUIT válido: antes era 30-12345678-9, que no
 * pasa la validación, y quien lo copiaba recibía el error (BUG-054). Una prueba lo controla.
 */
export const MENSAJES_CUIT = {
  formato: 'El CUIT tiene 11 dígitos, con o sin guiones (ej.: 30-71234567-1).',
  verificador: 'Revisá el CUIT: el último dígito no coincide con los anteriores. Copialo tal cual figura en tu constancia de ARCA.',
} as const;
