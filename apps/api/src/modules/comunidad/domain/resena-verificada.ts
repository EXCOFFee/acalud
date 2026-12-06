import type { EstadoModeracion, FuenteVerificacion } from './moderacion-resena';

/**
 * CU-15 (v2) · Publicar Reseña Pedagógica Verificada.
 *
 * RN-06 + V6: se reseña por una compra B2C confirmada o por el uso PROPIO del juego en la ludoteca
 * de una escuela donde el docente es miembro activo (préstamo o sesión a su nombre). RN-02: nada de
 * datos de alumnos (V62: el filtro automático solo detecta DNI). RN-15.3: 15 caracteres reales.
 */

export const COMENTARIO_MIN = 15;
export const COMENTARIO_MAX = 1500;

export const MENSAJE_NO_ELEGIBLE =
  'Solo los docentes que compraron este juego en Acalud o lo utilizan en la ludoteca de su institución pueden publicar una reseña verificada.';
export const MENSAJE_MODERADA = 'Tu reseña para este producto fue moderada por el equipo de Acalud y no puede volver a publicarse.';
export const MENSAJE_PUBLICADA = '¡Gracias por compartir tu experiencia! Tu reseña verificada ya está visible en la ficha del juego';
export const MENSAJE_ACTUALIZADA = 'Actualizamos tu reseña.';
export const MENSAJE_DUPLICADA = 'Tu reseña para este juego ya fue guardada. Podés editarla.';
export const RECORDATORIO_RN02 = 'Por normativa educativa y protección de menores, no incluyas nombres propios, DNI ni diagnósticos médicos de alumnos.';

/** Estados de una orden B2C que acreditan la compra (RN-06). */
export const ESTADOS_ORDEN_VERIFICADA = ['paid', 'preparing', 'shipped', 'delivered'] as const;
/** Estados de la suscripción bajo los que el uso en la ludoteca cuenta (CU-15 precondiciones). */
export const ESTADOS_SUSCRIPCION_VERIFICADA = ['active', 'past_due', 'cancellation_requested', 'retrieving', 'closed'] as const;

export type Respaldo =
  | { tipo: 'b2c_order'; pedido_id: string; numero_pedido: string }
  | { tipo: 'b2b_ludoteca'; institucion_id: string; institucion: string };

/** Lo que el docente elige acreditar; con un solo respaldo posible puede omitirse. */
export type RespaldoElegido = { tipo: 'b2c_order' } | { tipo: 'b2b_ludoteca'; institucion_id: string };

export interface MiResena {
  id: string;
  numero: number;
  calificacion: number;
  nivel_id: string;
  comentario: string;
  verificacion: FuenteVerificacion;
  institucion: string | null;
  aval_institucional: boolean;
  estado: EstadoModeracion;
}

export interface NivelAplicable {
  id: string;
  nombre: string;
  /** RN-08: solo Inicial, Primaria y Secundaria valen para el respaldo de una escuela. */
  admitido_en_ludoteca: boolean;
}

export interface DatosResena {
  calificacion: number;
  nivel_id: string;
  comentario: string;
}

export type ErrorCampo = { campo: 'calificacion' | 'nivel_id' | 'comentario' | 'respaldo'; mensaje: string };

/** DNI argentino evidente: 7 u 8 dígitos seguidos, o con puntos (12.345.678). */
const DNI = /(?<![\d.,])(?:\d{1,2}\.\d{3}\.\d{3}|\d{7,8})(?![\d.,]*\d)/;

/**
 * RNF-02: el comentario se guarda como texto plano. Se quitan etiquetas HTML y caracteres de
 * control (salvo saltos de línea); la pantalla además lo muestra escapado.
 */
export function sanearComentario(texto: string): string {
  const sinEtiquetas = texto.replace(/<[^>]*>/g, '').replace(/\t/g, ' ');
  // Caracteres de control fuera, salvo el salto de línea (U+000A).
  const limpio = [...sinEtiquetas].filter((c) => {
    const cp = c.codePointAt(0)!;
    return cp === 10 || (cp >= 32 && cp !== 127);
  });
  return limpio.join('').trim();
}

/** Pasos 6–7 y A5: valida y devuelve el comentario ya saneado. */
export function validarResena(d: { calificacion: unknown; nivel_id: unknown; comentario: unknown }): { ok: true; datos: DatosResena } | { ok: false; errores: ErrorCampo[] } {
  const errores: ErrorCampo[] = [];
  const calificacion = d.calificacion;
  if (typeof calificacion !== 'number' || !Number.isInteger(calificacion) || calificacion < 1 || calificacion > 5) {
    errores.push({ campo: 'calificacion', mensaje: 'Elegí una calificación de 1 a 5 estrellas.' });
  }
  if (typeof d.nivel_id !== 'string' || d.nivel_id.trim() === '') {
    errores.push({ campo: 'nivel_id', mensaje: 'Elegí el nivel educativo en que aplicaste el juego.' });
  }
  const comentario = typeof d.comentario === 'string' ? sanearComentario(d.comentario) : '';
  if ([...comentario].length < COMENTARIO_MIN) {
    errores.push({ campo: 'comentario', mensaje: `Contá tu experiencia en al menos ${COMENTARIO_MIN} caracteres.` });
  } else if ([...comentario].length > COMENTARIO_MAX) {
    errores.push({ campo: 'comentario', mensaje: 'Tu experiencia admite hasta 1.500 caracteres.' });
  } else if (DNI.test(comentario)) {
    errores.push({ campo: 'comentario', mensaje: RECORDATORIO_RN02 });
  }
  if (errores.length > 0) return { ok: false, errores };
  return { ok: true, datos: { calificacion: calificacion as number, nivel_id: (d.nivel_id as string).trim(), comentario } };
}

/** Paso 4: con un único respaldo se toma ese; con varios, el docente tiene que elegir. */
export function resolverRespaldo(posibles: Respaldo[], elegido: RespaldoElegido | undefined): Respaldo | null {
  if (elegido === undefined) return posibles.length === 1 ? posibles[0]! : null;
  if (elegido.tipo === 'b2c_order') return posibles.find((r) => r.tipo === 'b2c_order') ?? null;
  return posibles.find((r) => r.tipo === 'b2b_ludoteca' && r.institucion_id === elegido.institucion_id) ?? null;
}
