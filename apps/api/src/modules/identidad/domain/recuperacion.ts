import { contrasenaDeAltaValida, MENSAJE_CONTRASENA_ALTA } from './contrasena';

/**
 * CU-04 (v2) · Recuperar contraseña. Reglas y textos del CU, para que el servidor y la pantalla digan lo mismo.
 */

/** RN-04.2: el enlace vive 60 minutos y se usa una sola vez. */
export const VIGENCIA_TOKEN_RECUPERACION_MS = 60 * 60 * 1000;

/** Paso 7 / RN-04.1: la respuesta es idéntica exista o no el correo, o esté desactivada la cuenta. */
export const MENSAJE_RECUPERACION_SOLICITADA =
  'Si el correo ingresado está registrado en Acalud, recibirás en instantes un enlace para restablecer tu contraseña.';
/** A3. */
export const MENSAJE_ENLACE_VENCIDO = 'Este enlace de recuperación venció o ya fue utilizado. Solicitá uno nuevo para continuar.';
/** A5. */
export const MENSAJE_DEMASIADAS_SOLICITUDES = 'Realizaste demasiadas solicitudes seguidas. Esperá unos minutos antes de volver a intentarlo.';
/** Paso 16. */
export const MENSAJE_CONTRASENA_RESTABLECIDA = '¡Contraseña actualizada con éxito! Iniciá sesión con tu nueva clave';

export type CampoRestablecimiento = 'contrasena_nueva' | 'confirmar_contrasena';
export interface ErrorCampoRestablecimiento {
  campo: CampoRestablecimiento;
  mensaje: string;
}

export const MENSAJE_CONTRASENAS_DISTINTAS = 'Las contraseñas no coinciden.';
export const MENSAJE_CONTRASENA_IGUAL_A_LA_ACTUAL = 'La nueva contraseña debe ser diferente de la que usabas hasta ahora.';
export const MENSAJE_CONTRASENA_FILTRADA = 'Esa contraseña figura en listas de contraseñas comprometidas. Elegí otra.';

/** A4 (fortaleza y coincidencia). Se valida antes de tocar el enlace: un error acá no lo consume. */
export function validarNuevaContrasena(nueva: string, confirmacion: string): ErrorCampoRestablecimiento[] {
  const errores: ErrorCampoRestablecimiento[] = [];
  if (!contrasenaDeAltaValida(nueva)) errores.push({ campo: 'contrasena_nueva', mensaje: MENSAJE_CONTRASENA_ALTA });
  if (nueva !== confirmacion) errores.push({ campo: 'confirmar_contrasena', mensaje: MENSAJE_CONTRASENAS_DISTINTAS });
  return errores;
}
