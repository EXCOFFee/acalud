/**
 * CU-16 paso 6 / A3: el formulario valida en pantalla formato + dígito verificador módulo 11.
 * Misma regla que el backend (apps/api/src/modules/institucional/domain/cuit.ts), que es el que
 * decide: esta copia solo da aviso temprano (la web no puede importar el dominio de la API).
 */
const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

export function esCuitValido(valor: string): boolean {
  const cuit = valor.replace(/[\s-]/g, '');
  if (!/^\d{11}$/.test(cuit)) return false;
  const suma = PESOS.reduce((acc, peso, i) => acc + peso * Number(cuit[i]), 0);
  const resto = 11 - (suma % 11);
  if (resto === 10) return false;
  return (resto === 11 ? 0 : resto) === Number(cuit[10]);
}

/** V148: por qué no es válido (misma regla que la API): no son 11 dígitos, o el verificador no coincide. */
export function motivoCuitInvalido(valor: string): 'formato' | 'verificador' | null {
  if (!/^\d{11}$/.test(valor.replace(/[\s-]/g, ''))) return 'formato';
  return esCuitValido(valor) ? null : 'verificador';
}

/**
 * Mensajes de CU-16 A3, iguales a los de la API. El ejemplo tiene que ser un CUIT válido: antes era
 * 30-12345678-9, que no pasa la validación (BUG-054). lib/cuit.test.ts lo controla.
 */
export const MENSAJES_CUIT = {
  formato: 'El CUIT tiene 11 dígitos, con o sin guiones (ej.: 30-71234567-1).',
  verificador: 'Revisá el CUIT: el último dígito no coincide con los anteriores. Copialo tal cual figura en tu constancia de ARCA.',
} as const;

/** Ejemplo para el texto de ayuda del campo: el mismo del mensaje. */
export const EJEMPLO_CUIT = '30-71234567-1';
