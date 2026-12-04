import type { RespuestaExportable } from './ports/dashboard-pi.repository';

/**
 * CU-29 (v2) · Reglas puras de la exportación del Reporte del PI.
 */

/** A3 (decisión del usuario, 2026-12-04): por encima de este volumen se pide acotar el período. */
export const MAX_SESIONES_EXPORTABLES = 5000;

/**
 * RN-29.2 · Inyección de fórmulas (CSV/Formula Injection): un texto que empieza con = + - @ (o con
 * tabulador / retorno de carro, que algunas planillas también interpretan) se abre como fórmula.
 * Se antepone un apóstrofo para que Excel lo muestre como texto literal.
 */
export function celdaSegura(texto: string): string {
  return /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
}

/** Postcondición: Acalud_Reporte_PI_[NombreInstitucion]_[YYYY-MM-DD].pdf|xlsx (sin acentos ni caracteres raros). */
export function nombreArchivoReporte(institucion: string, fecha: string, formato: 'pdf' | 'xlsx'): string {
  const limpio =
    institucion
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'Institucion';
  return `Acalud_Reporte_PI_${limpio}_${fecha}.${formato}`;
}

/** Hoja Sesiones_Detalle: el valor de una respuesta "de forma legible". */
export function valorLegible(r: RespuestaExportable): string | number {
  switch (r.tipo) {
    case 'scale_1_5':
      return r.numero ?? '';
    case 'boolean':
      return r.booleano === null ? '' : r.booleano ? 'Sí' : 'No';
    case 'multi_choice':
      return (r.lista ?? []).join(', ');
    default:
      return r.texto ?? '';
  }
}
