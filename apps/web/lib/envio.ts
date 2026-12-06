// CU-11 · Reglas de envío compartidas por el carrito, la ficha del juego y el checkout.
import { ApiError, type ModalidadEnvio, type OpcionEnvio } from '@/lib/api';

/** A1: texto literal cuando el código postal no es válido. */
export const MENSAJE_CP_INVALIDO = 'Ingresá un código postal argentino válido (ej.: 1856 o C1425).';
/** A4: texto literal cuando el correo no responde. */
export const MENSAJE_CORREO_NO_DISPONIBLE = 'En este momento no podemos cotizar el envío con el correo. Intentá nuevamente en unos segundos';
/** A2: sin opciones para el código postal. */
export const MENSAJE_SIN_COBERTURA =
  'No encontramos opciones de envío disponibles para el código postal ingresado. Verificá el número o consultá por retiro en punto Acalud.';

/** Paso 3 (V47): 4 dígitos (1856), letra + 4 dígitos (C1425) o CPA de 8 caracteres (B1856ABC). */
export function codigoPostalValido(texto: string): boolean {
  return /^(\d{4}|[A-Za-z]\d{4}([A-Za-z]{3})?)$/.test(texto.trim());
}

export type FalloEnvio = { tipo: 'correo' | 'otro'; mensaje: string; reintentable: boolean };

/** Texto para el usuario según lo que respondió el servidor. */
export function interpretarFalloEnvio(err: unknown): FalloEnvio {
  if (err instanceof ApiError) {
    if (err.status === 503) return { tipo: 'correo', mensaje: MENSAJE_CORREO_NO_DISPONIBLE, reintentable: true };
    // 422: código postal (A1) o juego ya no disponible (A3); el servidor trae el texto del CU.
    if (err.status === 422) return { tipo: 'otro', mensaje: err.message.replace(/^[a-z_.]+: /, ''), reintentable: false };
  }
  return { tipo: 'otro', mensaje: 'No pudimos calcular el envío. Probá de nuevo.', reintentable: true };
}

/** Lo que el usuario eligió en el carrito, para precargar CU-12 (la revalida el servidor, RN-11.2). */
export interface EnvioElegido {
  codigo_postal: string;
  modalidad: ModalidadEnvio;
  nombre_servicio: string;
  costo: number;
}

const CLAVE = 'acalud_envio_elegido';

export function leerEnvioElegido(): EnvioElegido | null {
  try {
    const crudo = sessionStorage.getItem(CLAVE);
    if (crudo === null) return null;
    const d = JSON.parse(crudo) as Partial<EnvioElegido>;
    return typeof d.codigo_postal === 'string' && (d.modalidad === 'home_delivery' || d.modalidad === 'branch_pickup') && typeof d.costo === 'number'
      ? (d as EnvioElegido)
      : null;
  } catch {
    return null;
  }
}

export function guardarEnvioElegido(cp: string, o: OpcionEnvio): void {
  try {
    const e: EnvioElegido = { codigo_postal: cp, modalidad: o.modalidad, nombre_servicio: o.nombre_servicio, costo: o.costo };
    sessionStorage.setItem(CLAVE, JSON.stringify(e));
  } catch {
    /* sin sessionStorage */
  }
}

export function borrarEnvioElegido(): void {
  try {
    sessionStorage.removeItem(CLAVE);
  } catch {
    /* sin sessionStorage */
  }
}

/** "5 días hábiles" / "1 día hábil"; sin plazo fijo (retiro en el punto Acalud, V53) se avisa por correo. */
export function plazoTexto(dias: number | null): string {
  if (dias === null) return 'te avisamos por correo cuando esté listo';
  return `${dias} ${dias === 1 ? 'día hábil' : 'días hábiles'}`;
}
