/**
 * V136 · Formulario de contacto de la portada (reunión del 14/12/2026). Reglas puras: qué mensaje se
 * acepta y cuándo parece un bot. Todo lo que llega es texto de un desconocido: se acota y se recorta
 * acá, y la plantilla del email lo escapa antes de ponerlo en HTML.
 */
export const MOTIVOS_CONTACTO = {
  consulta: 'Consulta general',
  escuela: 'Mi escuela quiere sumarse',
  editorial: 'Soy de una editorial',
  pedido: 'Un pedido que hice',
} as const;
export type MotivoContacto = keyof typeof MOTIVOS_CONTACTO;

export const LIMITES_CONTACTO = { nombre: 80, correo: 254, mensajeMin: 10, mensaje: 2000 } as const;

const EMAIL_FORMATO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface MensajeContacto {
  nombre: string;
  correo: string;
  motivo: MotivoContacto;
  mensaje: string;
}

export interface ErrorCampo {
  campo: keyof MensajeContacto;
  mensaje: string;
}

export type ResultadoValidacion = { ok: true; datos: MensajeContacto } | { ok: false; errores: ErrorCampo[] };

function texto(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/** Valida el cuerpo y devuelve un mensaje por campo, para mostrarlo junto a cada campo del formulario. */
export function validarContacto(d: Record<string, unknown>): ResultadoValidacion {
  // Saltos de línea y tabs dentro del nombre o el correo no tienen uso legítimo: se rechazan.
  const nombre = texto(d.nombre);
  const correo = texto(d.correo).toLowerCase();
  const mensaje = texto(d.mensaje);
  const motivo = texto(d.motivo);
  const errores: ErrorCampo[] = [];

  if (nombre.length < 2 || nombre.length > LIMITES_CONTACTO.nombre || /[\r\n\t]/.test(nombre)) {
    errores.push({ campo: 'nombre', mensaje: `Escribí tu nombre (entre 2 y ${LIMITES_CONTACTO.nombre} caracteres).` });
  }
  if (correo.length > LIMITES_CONTACTO.correo || !EMAIL_FORMATO.test(correo)) {
    errores.push({ campo: 'correo', mensaje: 'Escribí un correo válido, por ejemplo nombre@escuela.edu.ar.' });
  }
  // `in` también encuentra lo heredado (`toString`, `__proto__`): solo valen las claves propias (V140).
  if (!Object.hasOwn(MOTIVOS_CONTACTO, motivo)) {
    errores.push({ campo: 'motivo', mensaje: 'Elegí el motivo de tu mensaje.' });
  }
  if (mensaje.length < LIMITES_CONTACTO.mensajeMin || mensaje.length > LIMITES_CONTACTO.mensaje) {
    errores.push({
      campo: 'mensaje',
      mensaje: `Contanos tu consulta (entre ${LIMITES_CONTACTO.mensajeMin} y ${LIMITES_CONTACTO.mensaje} caracteres).`,
    });
  }
  if (errores.length > 0) return { ok: false, errores };
  return { ok: true, datos: { nombre, correo, motivo: motivo as MotivoContacto, mensaje } };
}

/**
 * Trampa invisible, como en el alta (V90): `sitio_web` no lo ve una persona y un bot lo completa.
 * Si cae en la trampa se responde igual que un envío exitoso, para no enseñarle al bot qué lo delató.
 */
export function esBot(d: Record<string, unknown>): boolean {
  const trampa = d.sitio_web;
  return typeof trampa === 'string' ? trampa.trim() !== '' : trampa !== undefined && trampa !== null;
}
