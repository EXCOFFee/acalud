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
