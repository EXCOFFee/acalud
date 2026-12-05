/** CU-20 (v2) · Reglas puras de la solicitud de cancelación de la suscripción. */

/** Paso 4: motivos predefinidos (propuestos y aprobados por el usuario, 2026-12-05, V23). */
export const MOTIVOS_CANCELACION = {
  presupuesto: 'Restricción presupuestaria',
  bajo_uso: 'Bajo uso de la ludoteca por los docentes',
  cambio_pi: 'Cambio o cierre del Proyecto Institucional',
  insatisfaccion: 'Insatisfacción con el servicio o los juegos',
  otro_proveedor: 'Cambio a otro proveedor',
  otro: 'Otro',
} as const;
export type MotivoCancelacion = keyof typeof MOTIVOS_CANCELACION;

export interface PedidoCancelacion {
  motivo: string;
  detalle: string;
  /** YYYY-MM-DD: fecha sugerida para el retiro. */
  fecha: string;
  horario: string;
  contacto: string;
  /** "Confirmo que todos los ejemplares listados se encuentran reunidos para su devolución a Acalud." */
  confirmacion: boolean;
}

/** Paso 7 / A5: todos los campos obligatorios, fecha no pasada y la casilla tildada. */
export function validarCancelacion(p: PedidoCancelacion, hoy: string): { campo: string; mensaje: string }[] {
  const e: { campo: string; mensaje: string }[] = [];
  if (!(p.motivo in MOTIVOS_CANCELACION)) e.push({ campo: 'motivo', mensaje: 'Elegí el motivo de la cancelación.' });
  else if (p.motivo === 'otro' && p.detalle.trim().length < 10) e.push({ campo: 'detalle', mensaje: 'Contanos el motivo en al menos 10 caracteres.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.fecha) || Number.isNaN(Date.parse(p.fecha))) e.push({ campo: 'fecha', mensaje: 'Indicá la fecha sugerida para el retiro.' });
  else if (p.fecha < hoy) e.push({ campo: 'fecha', mensaje: 'La fecha sugerida para el retiro no puede ser anterior a hoy.' });
  if (p.horario.trim() === '') e.push({ campo: 'horario', mensaje: 'Indicá el horario en que la escuela puede entregar las cajas.' });
  if (p.contacto.trim() === '') e.push({ campo: 'contacto', mensaje: 'Indicá la persona de contacto en la escuela.' });
  if (!p.confirmacion) e.push({ campo: 'confirmacion', mensaje: 'Confirmá que todos los ejemplares están reunidos para su devolución.' });
  return e;
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Paso 9: description del ticket de retiro = motivo + datos de contacto y franja horaria. */
export function descripcionRetiro(p: PedidoCancelacion): string {
  const motivo = MOTIVOS_CANCELACION[p.motivo as MotivoCancelacion];
  const detalle = p.detalle.trim();
  return [
    `Motivo: ${motivo}${detalle ? ` — ${detalle}` : ''}.`,
    `Retiro sugerido: ${ddmm(p.fecha)}, ${p.horario.trim()}.`,
    `Contacto en la escuela: ${p.contacto.trim()}.`,
  ].join('\n');
}
