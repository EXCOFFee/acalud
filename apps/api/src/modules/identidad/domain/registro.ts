import { contrasenaDeAltaValida, MENSAJE_CONTRASENA_ALTA } from './contrasena';
import { normalizarNombreCompleto } from './nombre';

/**
 * CU-01 (v2) · Registrar Usuario. Validaciones del formulario (pasos 2–5 y A3). Se hacen en el
 * dominio, no en Zod, para devolver un error por campo con el texto del CU y no solo el primero.
 */
/** Versión de los Términos y la Política de Privacidad que se aceptan al registrarse (V89). Debe coincidir con `apps/web/lib/legal.ts`. */
export const VERSION_TERMINOS = '1.0';
/** V90: tiempo mínimo creíble entre abrir el formulario de alta y enviarlo (una persona tarda más). */
export const MS_FORMULARIO_MINIMO = 3000;
export const MENSAJE_REGISTRO_BLOQUEADO = 'No pudimos procesar el registro. Intentá nuevamente.';
export type MotivoBot = 'campo_trampa' | 'demasiado_rapido';

/**
 * V90 · Trampa invisible contra altas automáticas. `sitio_web` es un campo que una persona no ve y por
 * lo tanto llega vacío; `ms_formulario` es el tiempo que el formulario estuvo en pantalla. Si el cliente
 * no informa el tiempo (APK, integraciones) solo se evalúa la trampa: el tope por IP contiene el resto.
 */
export function detectarBot(d: { sitio_web?: unknown; ms_formulario?: unknown }): MotivoBot | null {
  if (typeof d.sitio_web === 'string' ? d.sitio_web.trim() !== '' : d.sitio_web !== undefined && d.sitio_web !== null) return 'campo_trampa';
  if (d.ms_formulario !== undefined && d.ms_formulario !== null) {
    if (typeof d.ms_formulario !== 'number' || !Number.isFinite(d.ms_formulario) || d.ms_formulario < MS_FORMULARIO_MINIMO) return 'demasiado_rapido';
  }
  return null;
}

export const NOMBRE_MIN = 3;
export const NOMBRE_MAX = 150;
const EMAIL_MAX = 254;
const EMAIL_FORMATO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const MENSAJE_REGISTRO_OK = '¡Cuenta creada con éxito! Te enviamos un correo para verificar tu dirección';
export const MENSAJE_CORREO_REGISTRADO = 'Ya existe una cuenta registrada con ese correo electrónico. Podés iniciar sesión o recuperar tu contraseña.';

export type CampoRegistro = 'nombre_completo' | 'email' | 'contrasena' | 'confirmar_contrasena' | 'acepta_terminos';
export interface ErrorCampoRegistro {
  campo: CampoRegistro;
  mensaje: string;
}

export interface DatosRegistro {
  nombreCompleto: string;
  email: string;
  contrasena: string;
}

export function validarRegistro(d: {
  nombre_completo?: unknown;
  email?: unknown;
  contrasena?: unknown;
  confirmar_contrasena?: unknown;
  acepta_terminos?: unknown;
}): { ok: true; datos: DatosRegistro } | { ok: false; errores: ErrorCampoRegistro[] } {
  const errores: ErrorCampoRegistro[] = [];

  const nombre = typeof d.nombre_completo === 'string' ? normalizarNombreCompleto(d.nombre_completo) : '';
  const largoNombre = [...nombre].length;
  if (largoNombre < NOMBRE_MIN || largoNombre > NOMBRE_MAX) {
    errores.push({ campo: 'nombre_completo', mensaje: `Ingresá tu nombre y apellido (entre ${NOMBRE_MIN} y ${NOMBRE_MAX} caracteres).` });
  }

  const email = typeof d.email === 'string' ? d.email.trim() : '';
  if (email.length > EMAIL_MAX || !EMAIL_FORMATO.test(email)) {
    errores.push({ campo: 'email', mensaje: 'Ingresá un correo electrónico válido.' });
  }

  const contrasena = typeof d.contrasena === 'string' ? d.contrasena : '';
  if (!contrasenaDeAltaValida(contrasena)) {
    errores.push({ campo: 'contrasena', mensaje: MENSAJE_CONTRASENA_ALTA });
  }
  if (d.confirmar_contrasena !== contrasena) {
    errores.push({ campo: 'confirmar_contrasena', mensaje: 'Las contraseñas no coinciden.' });
  }

  if (d.acepta_terminos !== true) {
    errores.push({ campo: 'acepta_terminos', mensaje: 'Para crear tu cuenta tenés que aceptar los Términos y la Política de Privacidad.' });
  }

  if (errores.length > 0) return { ok: false, errores };
  return { ok: true, datos: { nombreCompleto: nombre, email, contrasena } };
}
