/**
 * CU-12 A2 (V50) · Datos para pagar por transferencia. Salen de las mismas variables de entorno que
 * usa CU-18 (ACALUD_CBU, ACALUD_ALIAS, ACALUD_CUIT); el titular es la razón social del membrete
 * (ACALUD_RAZON_SOCIAL). Sin CBU no se ofrece la transferencia.
 */
export interface DatosTransferencia {
  cbu: string;
  alias: string | null;
  cuit: string | null;
  titular: string | null;
}

/** CU-12 A2: plazo de reserva del stock de una orden por transferencia (V1: horas hábiles). */
export const VIGENCIA_TRANSFERENCIA_HORAS = 48;

export function leerDatosTransferencia(entorno: Record<string, string | undefined>): DatosTransferencia | null {
  const leer = (clave: string): string | null => entorno[clave]?.trim() || null;
  const cbu = leer('ACALUD_CBU');
  if (cbu === null) return null;
  return { cbu, alias: leer('ACALUD_ALIAS'), cuit: leer('ACALUD_CUIT'), titular: leer('ACALUD_RAZON_SOCIAL') };
}
