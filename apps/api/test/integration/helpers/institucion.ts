import { randomInt, randomUUID } from 'node:crypto';

const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/**
 * CUIT válido al azar (CU-16 A3: dígito verificador módulo 11), con formato XX-XXXXXXXX-X.
 * Se descartan los prefijos cuyo verificador daría 10 (no existe CUIT válido para ellos).
 */
export function cuitValido(prefijo = '30'): string {
  for (;;) {
    const cuerpo = prefijo + String(randomInt(10_000_000, 100_000_000));
    const suma = [...cuerpo].reduce((acc, d, i) => acc + Number(d) * PESOS[i]!, 0);
    const resto = 11 - (suma % 11);
    if (resto === 10) continue;
    const verificador = resto === 11 ? 0 : resto;
    return `${cuerpo.slice(0, 2)}-${cuerpo.slice(2)}-${verificador}`;
  }
}

/** Cuerpo válido de POST /api/v1/instituciones (CU-16 v2), con lo que se quiera pisar. */
export function cuerpoInstitucion(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    nombre_legal: 'Escuela Normal N°1',
    identificador_tributario: cuitValido(),
    tipo_gestion: 'estatal',
    niveles: ['Primaria'],
    email_institucional: `${randomUUID()}@institucion.edu.ar`,
    domicilio: {
      calle: 'San Martín',
      numero: '450',
      localidad: 'La Plata',
      provincia: 'Buenos Aires',
      codigo_postal: '1900',
    },
    ...extra,
  };
}
