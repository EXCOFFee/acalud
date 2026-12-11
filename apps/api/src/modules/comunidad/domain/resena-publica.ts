/**
 * CU-07 (v2) · Reseñas en la ficha pública y su reporte (A5).
 *
 * RN-07.2 + V7: se muestran las `published` y también las `flagged` (un reporte no oculta); primero
 * las que tienen Aval Institucional y después las más recientes. V40: el motivo sale de una lista fija
 * y queda en la auditoría `review_flagged`.
 */

export type MotivoReporte = 'spam' | 'datos_menores' | 'ofensivo' | 'otro';

export const MOTIVOS_REPORTE: Record<MotivoReporte, string> = {
  spam: 'Spam o publicidad',
  datos_menores: 'Datos personales de menores',
  ofensivo: 'Lenguaje ofensivo',
  otro: 'Otro',
};

/**
 * V118 · RN-02 (Ley 25.326 y Ley 26.061): si alguien avisa que la reseña expone datos de un menor, el daño
 * de dejarla visible es mayor que el de ocultarla por error. Se oculta al instante y queda pendiente de revisión
 * hasta que un admin la restituya o confirme el ocultamiento (CU-35).
 */
export const ocultaAlReportar = (motivo: MotivoReporte): boolean => motivo === 'datos_menores';
export const ACCION_AUTO_OCULTA = 'review_auto_hidden_minor_data';

export const DETALLE_MAX = 300;
export const MENSAJE_DETALLE_OBLIGATORIO = 'Contanos brevemente qué problema tiene la reseña.';
export const MENSAJE_REPORTE_DUPLICADO = 'Ya reportaste esta reseña. Un administrador la va a revisar.';
export const MENSAJE_REPORTE_OK = 'Gracias por avisarnos. Un administrador va a revisar la reseña.';

/** "Otro" exige una descripción; en el resto es opcional. Devuelve el detalle normalizado. */
export function normalizarDetalle(motivo: MotivoReporte, detalle: string | undefined): { ok: true; detalle: string | null } | { ok: false; mensaje: string } {
  const limpio = detalle?.trim() ?? '';
  if (motivo === 'otro' && limpio.length === 0) return { ok: false, mensaje: MENSAJE_DETALLE_OBLIGATORIO };
  return { ok: true, detalle: limpio.length === 0 ? null : limpio };
}

export interface ResenaPublica {
  id: string;
  autor: string;
  nivel: string;
  verificacion: 'compra_verificada' | 'uso_en_ludoteca';
  /** Nombre de la institución cuando la reseña tiene Aval Institucional; si no, `null`. */
  aval_institucional: string | null;
  calificacion: number;
  comentario: string;
  fecha: string;
  reportada_por_mi: boolean;
}
