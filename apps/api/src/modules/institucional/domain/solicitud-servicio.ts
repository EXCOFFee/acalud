import type { TipoSolicitud } from './ports/solicitudes-servicio.repository';

/** CU-19 (v2) · Reglas puras de una solicitud de servicio. */

export const MIN_DESCRIPCION = 15;

export interface SolicitudEntrada {
  tipo: TipoSolicitud;
  ejemplarId: string | null;
  /** Paso 6: severidad informada en mantenimiento (incompleto o dañado). */
  severidad: 'incomplete' | 'damaged' | null;
  descripcion: string;
  /** YYYY-MM-DD. */
  fecha: string | null;
}

/**
 * Paso 8 / A6 (y A2 paso 3): ejemplar elegido en los tickets físicos, descripción de 15+
 * caracteres, fecha sugerida no pasada; en jornadas la fecha es obligatoria y futura.
 */
export function validarSolicitud(s: SolicitudEntrada, hoy: string): { campo: string | null; mensaje: string }[] {
  const errores: { campo: string | null; mensaje: string }[] = [];
  const fisico = s.tipo === 'maintenance' || s.tipo === 'replacement';
  if (fisico && !s.ejemplarId) errores.push({ campo: 'ejemplar', mensaje: 'Elegí el ejemplar afectado.' });
  if (s.tipo === 'maintenance' && !s.severidad) errores.push({ campo: 'severidad', mensaje: 'Indicá si el ejemplar está incompleto o dañado.' });
  if (s.descripcion.trim().length < MIN_DESCRIPCION) {
    errores.push({
      campo: 'descripcion',
      mensaje: s.tipo === 'special_workshop'
        ? `Describí la jornada (niveles, cantidad de cursos o turnos y objetivos) en al menos ${MIN_DESCRIPCION} caracteres.`
        : `Describí el inconveniente en al menos ${MIN_DESCRIPCION} caracteres.`,
    });
  }
  const fechaValida = s.fecha !== null && /^\d{4}-\d{2}-\d{2}$/.test(s.fecha) && !Number.isNaN(Date.parse(s.fecha));
  if (s.tipo === 'special_workshop') {
    if (!fechaValida) errores.push({ campo: 'fecha', mensaje: 'Indicá la fecha tentativa de la jornada.' });
    else if (s.fecha! <= hoy) errores.push({ campo: 'fecha', mensaje: 'La fecha de la jornada tiene que ser futura.' });
  } else if (s.fecha !== null) {
    if (!fechaValida) errores.push({ campo: 'fecha', mensaje: 'La fecha sugerida no es válida.' });
    else if (s.fecha < hoy) errores.push({ campo: 'fecha', mensaje: 'La fecha sugerida no puede ser anterior a hoy.' });
  }
  return errores;
}

/**
 * Paso 10: condición del ejemplar tras abrir el ticket. Reposición → dañado; mantenimiento → la
 * severidad informada. Nunca mejora lo que ya estaba peor (un dañado no vuelve a incompleto).
 */
export function condicionTrasTicket(tipo: 'maintenance' | 'replacement', severidad: 'incomplete' | 'damaged' | null, actual: string): 'incomplete' | 'damaged' {
  const pedida = tipo === 'replacement' ? 'damaged' : (severidad ?? 'incomplete');
  return actual === 'damaged' ? 'damaged' : pedida;
}
