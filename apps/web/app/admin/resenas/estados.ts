import type { EstadoModeracion, FuenteVerificacion } from '@/lib/api';

type Variante = 'marca' | 'neutra' | 'ok' | 'off';

/** Etiquetas de moderation_status (CU-35 paso 3). */
export const ESTADOS_RESENA: Record<EstadoModeracion, { etiqueta: string; variante: Variante }> = {
  flagged: { etiqueta: 'Pendiente de revisión', variante: 'marca' },
  published: { etiqueta: 'Publicada', variante: 'ok' },
  hidden: { etiqueta: 'Oculta', variante: 'off' },
};

/** V118: etiqueta de las ocultadas automáticamente que esperan revisión. */
export const ETIQUETA_REVISION_MENORES = 'Datos de menores · revisar';

/** Fuente de verificación (RN-06). */
export const FUENTES: Record<FuenteVerificacion, string> = {
  b2c_order: 'Compra particular (B2C)',
  b2b_ludoteca: 'Ludoteca institucional (B2B)',
};

/** Eventos de audit_log que forman el historial de moderación (V29). */
export const HITOS_RESENA: Record<string, string> = {
  review_approved: 'Aprobada',
  review_published: 'Restituida',
  review_hidden: 'Ocultada',
  review_flagged: 'Reportada',
  review_auto_hidden_minor_data: 'Ocultada automáticamente: reporte de datos de menores',
  review_institutional_badge_updated: 'Aval institucional actualizado',
};

/** A6: mismas reglas que el servidor. */
export const MOTIVO_MIN = 10;
export const MOTIVO_MAX = 500;
export const MENSAJE_MOTIVO_CORTO = 'Ingresá un motivo claro (mínimo 10 caracteres) para dejar constancia en auditoría y notificar al autor.';
