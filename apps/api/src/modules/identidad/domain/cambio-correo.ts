import { normalizarEmail } from './email';

/** CU-06 (v2) · Cambiar correo: constantes, mensajes y validación de la solicitud. */

/** Paso 6: el enlace vale 24 horas. */
export const VIGENCIA_TOKEN_CAMBIO_CORREO_MS = 24 * 60 * 60 * 1000;
/** A2: tras 5 contraseñas erróneas en 15 minutos se bloquea el pedido (V83). */
export const MAX_FALLOS_CONTRASENA_CAMBIO_CORREO = 5;
export const VENTANA_FALLOS_CAMBIO_CORREO_MS = 15 * 60 * 1000;

export const MENSAJE_CONTRASENA_ACTUAL_INCORRECTA = 'La contraseña actual ingresada es incorrecta.';
export const MENSAJE_CORREO_IGUAL = 'El nuevo correo debe ser diferente al correo actual.';
export const MENSAJE_CORREOS_NO_COINCIDEN = 'Los correos ingresados no coinciden.';
export const MENSAJE_CORREO_INVALIDO = 'Ingresá un correo electrónico válido, con el formato vos@escuela.edu.ar.';
/** A4 (texto del CU, V84). */
export const MENSAJE_CORREO_OCUPADO = 'No es posible utilizar ese correo electrónico porque ya se encuentra asociado a otra cuenta.';
/** A4 en la confirmación: otra cuenta lo tomó entre el pedido y el enlace. */
export const MENSAJE_CORREO_YA_NO_DISPONIBLE =
  'Ese correo electrónico dejó de estar disponible porque otra cuenta lo registró. Iniciá el cambio nuevamente con otra dirección.';
/** A5. */
export const MENSAJE_ENLACE_CAMBIO_VENCIDO =
  'El enlace de confirmación venció o ya fue utilizado. Ingresá a Mi Cuenta para solicitar nuevamente el cambio de correo.';
/** A7. */
export const MENSAJE_DEMASIADOS_INTENTOS_CAMBIO =
  'Hiciste demasiados intentos seguidos. Esperá unos minutos antes de volver a intentarlo, o restablecé tu contraseña si no la recordás.';
export const MENSAJE_SOLICITUD_ENVIADA = (nuevo: string): string =>
  `Te enviamos un enlace de confirmación a ${nuevo}. Tu correo actual seguirá vigente hasta que confirmes el cambio.`;
export const MENSAJE_SOLICITUD_CANCELADA = 'Cancelamos la solicitud. Tu correo actual no se modificó.';
export const MENSAJE_CORREO_ACTUALIZADO = (nuevo: string): string =>
  `¡Correo electrónico actualizado con éxito! A partir de ahora iniciá sesión con ${nuevo}.`;

export interface ErrorCampoCambioCorreo {
  campo: 'nuevo_email' | 'confirmar_email' | 'contrasena';
  mensaje: string;
}

const FORMATO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Pasos 4 y 5: completitud, formato, coincidencia y que difiera del correo actual (un mensaje por campo). */
export function validarCambioCorreo(
  d: { nuevoEmail: string; confirmacion: string; contrasena: string },
  emailActual: string,
): ErrorCampoCambioCorreo[] {
  const errores: ErrorCampoCambioCorreo[] = [];
  const nuevo = normalizarEmail(d.nuevoEmail);
  if (!FORMATO_EMAIL.test(nuevo) || nuevo.length > 254) {
    errores.push({ campo: 'nuevo_email', mensaje: MENSAJE_CORREO_INVALIDO });
  } else if (nuevo === normalizarEmail(emailActual)) {
    errores.push({ campo: 'nuevo_email', mensaje: MENSAJE_CORREO_IGUAL });
  }
  if (normalizarEmail(d.confirmacion) !== nuevo) {
    errores.push({ campo: 'confirmar_email', mensaje: MENSAJE_CORREOS_NO_COINCIDEN });
  }
  if (d.contrasena === '') errores.push({ campo: 'contrasena', mensaje: 'Ingresá tu contraseña actual.' });
  return errores;
}
