import type { CampoPi, TipoCampoPi } from '@/lib/api';

/** CU-25 paso 4 · Bloque 1: núcleo fijo de Acalud (solo lectura). */
export const NUCLEO_FIJO = [
  'Fecha de sesión',
  'Préstamo / Juego',
  'Curso / División',
  'Cantidad aproximada de alumnos',
  'Duración en minutos',
  'Satisfacción general (escala 1 a 5)',
] as const;

/** RNF-01: tipos de pregunta en lenguaje cotidiano. */
export const TIPOS: { valor: TipoCampoPi; etiqueta: string }[] = [
  { valor: 'scale_1_5', etiqueta: 'Escala 1 a 5' },
  { valor: 'single_choice', etiqueta: 'Selección única' },
  { valor: 'multi_choice', etiqueta: 'Selección múltiple' },
  { valor: 'boolean', etiqueta: 'Sí / No' },
  { valor: 'short_text', etiqueta: 'Texto breve' },
];
export const ETIQUETA_TIPO = Object.fromEntries(TIPOS.map((t) => [t.valor, t.etiqueta])) as Record<TipoCampoPi, string>;
export const esSeleccion = (t: TipoCampoPi): boolean => t === 'single_choice' || t === 'multi_choice';

/** RNF-01: alerta informativa por encima de este número de campos propios. */
export const LIMITE_SUGERIDO = 8;

/** Campo en edición: `uid` estable para la lista y `claveManual` para no pisar claves elegidas (RN-25.2). */
export interface CampoBorrador extends Omit<CampoPi, 'opciones'> {
  uid: string;
  claveManual: boolean;
  /** Una opción por línea, tal como la escribe el Encargado. */
  opcionesTexto: string;
}

export interface Borrador {
  titulo: string;
  campos: CampoBorrador[];
}

let contador = 0;
export const nuevoUid = (): string => `c${Date.now().toString(36)}${(contador++).toString(36)}`;

export function aBorrador(titulo: string, campos: CampoPi[]): Borrador {
  return {
    titulo,
    campos: campos.map((c) => ({ ...c, uid: nuevoUid(), claveManual: true, opcionesTexto: (c.opciones ?? []).join('\n') })),
  };
}

/** Paso 5: clave interna a partir de la etiqueta ("¿Hubo trabajo en equipo?" → "hubo_trabajo_en_equipo"). */
export function claveDesde(etiqueta: string): string {
  return etiqueta
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)
    .replace(/_+$/, '');
}

export const opcionesDe = (c: CampoBorrador): string[] => c.opcionesTexto.split('\n').map((o) => o.trim()).filter(Boolean);

export const aCampoPi = (c: CampoBorrador): CampoPi => ({
  clave: c.clave.trim(),
  etiqueta: c.etiqueta.trim(),
  tipo: c.tipo,
  opciones: esSeleccion(c.tipo) ? opcionesDe(c) : null,
  obligatorio: c.obligatorio,
});

/** Paso 8: validación en pantalla (el servidor revalida todo). Devuelve errores por uid y generales. */
export function validar(b: Borrador, declaracion: boolean): { porCampo: Record<string, string[]>; generales: string[] } {
  const porCampo: Record<string, string[]> = {};
  const generales: string[] = [];
  const agregar = (uid: string, m: string) => (porCampo[uid] ??= []).push(m);
  if (b.titulo.trim() === '') generales.push('Ingresá el título del cuestionario.');
  const vistas = new Set<string>();
  b.campos.forEach((c, i) => {
    const n = i + 1;
    if (c.etiqueta.trim() === '') agregar(c.uid, `Completá la etiqueta del campo ${n}.`);
    const clave = c.clave.trim();
    if (!/^[a-z0-9_]{1,60}$/.test(clave)) agregar(c.uid, `La clave del campo ${n} solo admite minúsculas, números y guion bajo, sin espacios (hasta 60).`);
    else if (vistas.has(clave)) agregar(c.uid, `La clave «${clave}» está repetida: cada campo necesita una clave única.`);
    vistas.add(clave);
    if (esSeleccion(c.tipo) && new Set(opcionesDe(c).map((o) => o.toLowerCase())).size < 2) agregar(c.uid, `El campo ${n} necesita al menos 2 opciones distintas.`);
  });
  if (!declaracion) generales.push('Confirmá la declaración de privacidad para publicar.');
  return { porCampo, generales };
}
