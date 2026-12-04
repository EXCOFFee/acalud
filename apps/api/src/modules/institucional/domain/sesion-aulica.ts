import type { TipoCampoPi } from './ports/cuestionario-pi.repository';

/**
 * CU-26 (v2) · Reglas puras de la carga de una sesión áulica: rangos del núcleo fijo (A3),
 * obligatoriedad del PI (RN-09) y valores según el tipo de cada campo (RN-25.1).
 */

export interface CampoSesion {
  id: string;
  etiqueta: string;
  tipo: TipoCampoPi;
  opciones: string[] | null;
  obligatorio: boolean;
}

export type ValorRespuesta = number | string | boolean | string[] | null;

export interface NucleoSesion {
  /** YYYY-MM-DD. */
  fecha: string;
  curso: string;
  alumnos: number;
  duracion: number;
  satisfaccion: number;
}

/** Error de la carga: `campo` es la clave del núcleo ('fecha', 'curso', …) o el id del campo del PI. */
export interface ErrorSesion {
  campo: string | null;
  mensaje: string;
}

/** Respuesta lista para session_field_answers, en la columna de su tipo (paso 8). */
export interface RespuestaTipada {
  campoId: string;
  valorNumero: number | null;
  valorTexto: string | null;
  valorBooleano: boolean | null;
  valorJson: string[] | null;
}

const MAX_TEXTO = 500;

const vacia = (v: ValorRespuesta | undefined): boolean => v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
const entero = (n: number, min: number, max: number): boolean => Number.isInteger(n) && n >= min && n <= max;
const ddmmaaaa = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * Pasos 6–7 / A3: valida el núcleo y las respuestas y las tipa. Junta todos los errores para
 * marcarlos juntos sin perder lo cargado. `hoy` y `retiro` son fechas YYYY-MM-DD de Argentina.
 */
export function validarSesion(
  n: NucleoSesion,
  campos: CampoSesion[],
  respuestas: { campoId: string; valor: ValorRespuesta }[],
  hoy: string,
  retiro: string,
): { errores: ErrorSesion[]; respuestas: RespuestaTipada[] } {
  const errores: ErrorSesion[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(n.fecha) || Number.isNaN(Date.parse(n.fecha))) errores.push({ campo: 'fecha', mensaje: 'Ingresá la fecha de la sesión.' });
  else if (n.fecha > hoy) errores.push({ campo: 'fecha', mensaje: 'La fecha de la sesión no puede ser futura.' });
  else if (n.fecha < retiro) errores.push({ campo: 'fecha', mensaje: `La fecha de la sesión no puede ser anterior al retiro del juego (${ddmmaaaa(retiro)}).` });
  const curso = n.curso.trim();
  if (curso === '') errores.push({ campo: 'curso', mensaje: 'Ingresá el curso o la división.' });
  else if (curso.length > 80) errores.push({ campo: 'curso', mensaje: 'El curso o la división admite hasta 80 caracteres.' });
  if (!entero(n.alumnos, 1, 200)) errores.push({ campo: 'alumnos', mensaje: 'La cantidad aproximada de alumnos debe ser un número entero entre 1 y 200.' });
  if (!entero(n.duracion, 1, 480)) errores.push({ campo: 'duracion', mensaje: 'La duración debe ser un número entero de minutos entre 1 y 480.' });
  if (!entero(n.satisfaccion, 1, 5)) errores.push({ campo: 'satisfaccion', mensaje: 'Elegí la satisfacción general, de 1 a 5 estrellas.' });

  const porId = new Map(respuestas.map((r) => [r.campoId, r.valor]));
  const ids = new Set(campos.map((c) => c.id));
  if (respuestas.some((r) => !ids.has(r.campoId))) {
    errores.push({ campo: null, mensaje: 'Hay una respuesta que no corresponde a ninguna pregunta de este cuestionario. Refrescá el formulario.' });
  }

  const tipadas: RespuestaTipada[] = [];
  for (const c of campos) {
    const v = porId.get(c.id);
    if (vacia(v)) {
      // RN-09: los opcionales sin responder no generan fila.
      if (c.obligatorio) errores.push({ campo: c.id, mensaje: `Respondé «${c.etiqueta}»: es obligatoria para el Proyecto Institucional.` });
      continue;
    }
    const base: RespuestaTipada = { campoId: c.id, valorNumero: null, valorTexto: null, valorBooleano: null, valorJson: null };
    const invalido = (m: string) => errores.push({ campo: c.id, mensaje: m });
    switch (c.tipo) {
      case 'scale_1_5':
        if (typeof v === 'number' && entero(v, 1, 5)) tipadas.push({ ...base, valorNumero: v });
        else invalido(`«${c.etiqueta}» admite valores del 1 al 5.`);
        break;
      case 'boolean':
        if (typeof v === 'boolean') tipadas.push({ ...base, valorBooleano: v });
        else invalido(`«${c.etiqueta}» admite Sí o No.`);
        break;
      case 'short_text':
        if (typeof v === 'string' && v.trim().length <= MAX_TEXTO) tipadas.push({ ...base, valorTexto: v.trim() });
        else invalido(`«${c.etiqueta}» admite un texto de hasta ${MAX_TEXTO} caracteres.`);
        break;
      case 'single_choice':
        if (typeof v === 'string' && (c.opciones ?? []).includes(v)) tipadas.push({ ...base, valorTexto: v });
        else invalido(`Elegí una de las opciones de «${c.etiqueta}».`);
        break;
      case 'multi_choice': {
        const elegidas = Array.isArray(v) ? [...new Set(v)] : null;
        if (elegidas !== null && elegidas.every((o) => typeof o === 'string' && (c.opciones ?? []).includes(o))) tipadas.push({ ...base, valorJson: elegidas });
        else invalido(`«${c.etiqueta}» tiene una opción que no está permitida.`);
        break;
      }
    }
  }
  return { errores, respuestas: tipadas };
}
