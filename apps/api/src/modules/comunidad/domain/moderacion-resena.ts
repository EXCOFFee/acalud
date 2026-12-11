/** CU-35 (v2) · Reglas puras de la moderación de reseñas pedagógicas. */

export type EstadoModeracion = 'published' | 'flagged' | 'hidden';
export type FuenteVerificacion = 'b2c_order' | 'b2b_ludoteca';
export type AccionResena = 'aprobar' | 'restituir' | 'ocultar' | 'otorgar_aval' | 'revocar_aval';

/** V28: atajos tomados de los ejemplos del CU; completan el motivo, que se puede editar. */
export const ATAJOS_MOTIVO = [
  'Lenguaje ofensivo o discriminatorio.',
  'Spam o publicidad ajena al uso pedagógico.',
  'Menciona nombres, DNI o diagnósticos de alumnos (RN-02).',
] as const;

export const MOTIVO_MIN = 10;
export const MOTIVO_MAX = 500;
/** A6: texto literal del CU. */
export const MENSAJE_MOTIVO_CORTO = `Ingresá un motivo claro (mínimo ${MOTIVO_MIN} caracteres) para dejar constancia en auditoría y notificar al autor.`;

export function validarMotivoOcultar(motivo: string): string | null {
  const m = motivo.trim();
  if (m.length < MOTIVO_MIN) return MENSAJE_MOTIVO_CORTO;
  if (m.length > MOTIVO_MAX) return `El motivo admite hasta ${MOTIVO_MAX} caracteres.`;
  return null;
}

/** RN-35.1: el aval solo se OTORGA a reseñas publicadas de escuelas verificadas (B2B). */
export function avalElegible(r: { estado: EstadoModeracion; fuente: FuenteVerificacion; institucionId: string | null }): boolean {
  return r.estado === 'published' && r.fuente === 'b2b_ludoteca' && r.institucionId !== null;
}

/**
 * Paso 5 / A3 / A4: acciones habilitadas según el estado.
 * V118: una reseña ocultada automáticamente por datos de menores sigue pendiente de revisión; el admin la
 * restituye o confirma el ocultamiento con motivo (que es cuando se avisa al autor).
 */
export function accionesPermitidas(r: {
  estado: EstadoModeracion;
  fuente: FuenteVerificacion;
  institucionId: string | null;
  aval: boolean;
  revisionPendiente?: boolean;
}): AccionResena[] {
  const a: AccionResena[] = [];
  if (r.estado === 'flagged') a.push('aprobar');
  if (r.estado === 'hidden') a.push('restituir');
  if (r.estado !== 'hidden' || r.revisionPendiente === true) a.push('ocultar');
  if (!r.aval && avalElegible(r)) a.push('otorgar_aval');
  // V7: un reporte no le quita el aval; se puede revocar mientras no esté oculta.
  if (r.aval && r.estado !== 'hidden') a.push('revocar_aval');
  return a;
}

/** V29: la aprobación se audita según el origen. */
export const eventoPublicacion = (desde: EstadoModeracion): 'review_approved' | 'review_published' => (desde === 'flagged' ? 'review_approved' : 'review_published');
