import type { ErrorCampoPi } from './errores';
import type { CampoPi, TipoCampoPi } from './ports/cuestionario-pi.repository';

/**
 * CU-25 (v2) · Reglas puras del cuestionario del PI: términos prohibidos (RN-02), validación
 * estructural (A5, RN-25.1) y plantillas sugeridas por nivel (A2).
 */

export const TIPOS_CAMPO_PI: readonly TipoCampoPi[] = ['scale_1_5', 'single_choice', 'multi_choice', 'boolean', 'short_text'];
const DE_SELECCION: readonly TipoCampoPi[] = ['single_choice', 'multi_choice'];

/** Minúsculas, sin acentos y con la puntuación como espacio: "¿DNI del Niño?" → " dni del nino ". */
function normalizar(texto: string): string {
  return ` ${texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

/**
 * RN-02 (Decreto 2299/11, Ley 25.326) · Ejemplos del CU más sinónimos evidentes (decisión del
 * usuario, 2026-12-04). "Nombre" solo junto a alumno/estudiante/niño, para no bloquear "nombre del juego".
 */
const TERMINOS_PROHIBIDOS: readonly RegExp[] = [
  /\bdni\b/,
  /\bdocumentos?\b/,
  /\bcuil\b/,
  /\blegajos?\b/,
  /\bapellidos?\b/,
  /\bnombres? (?:y apellidos? )?(?:del|de la|de los|de las|de cada) (?:alumn|estudiant|nin|chic)/,
  /\bnombre completo\b/,
  /\bcomo se llama\b/,
  /\bdiagnostic/,
  /\bcertificados? medicos?\b/,
  /\bhistorias? clinicas?\b/,
  /\bmedicacion/,
  /\bmedicamentos?\b/,
  /\btea\b/,
  /\btdah\b/,
  /\btgd\b/,
  /\bautis/,
  /\basperger\b/,
  /\bdiscapacidad/,
  /\bpatologi/,
  /\benfermedad/,
  /\bdomicilio/,
  /\bdireccion (?:del|de la|de los|de las) (?:alumn|estudiant|nin|chic)/,
  /\btelefono/,
  /\bfecha de nacimiento\b/,
];

/** A4: ¿la etiqueta pide datos personales o clínicos de alumnos? */
export function etiquetaProhibida(etiqueta: string): boolean {
  const t = normalizar(etiqueta);
  return TERMINOS_PROHIBIDOS.some((re) => re.test(t));
}

export interface PlantillaPiEntrada {
  titulo: string;
  campos: { clave: string; etiqueta: string; tipo: TipoCampoPi; opciones?: string[] | null | undefined; obligatorio: boolean }[];
  /** Paso 8: "Confirmo que ningún campo solicita identidad ni diagnósticos médicos de alumnos". */
  declaracionPrivacidad: boolean;
  /** A3: confirmación de publicar sin campos propios (solo el núcleo fijo). */
  soloNucleo: boolean;
}

export const CLAVE_PI_RE = /^[a-z0-9_]{1,60}$/;

/** Clave interna sugerida a partir de la etiqueta (paso 5): "¿Hubo trabajo en equipo?" → "hubo_trabajo_en_equipo". */
export function claveDesdeEtiqueta(etiqueta: string): string {
  return normalizar(etiqueta).trim().replace(/ /g, '_').slice(0, 60).replace(/_+$/, '');
}

/**
 * Pasos 8–9 / A5 / RN-25.1: normaliza la plantilla y junta TODOS los errores estructurales
 * (cada uno con su campo), para marcarlos juntos sin perder lo cargado.
 */
export function validarPlantillaPi(p: PlantillaPiEntrada): { titulo: string; campos: CampoPi[]; errores: ErrorCampoPi[] } {
  const errores: ErrorCampoPi[] = [];
  const titulo = p.titulo.trim();
  if (titulo === '') errores.push({ campo: null, mensaje: 'Ingresá el título del cuestionario.' });
  else if (titulo.length > 160) errores.push({ campo: null, mensaje: 'El título admite hasta 160 caracteres.' });
  if (p.campos.length === 0 && !p.soloNucleo) {
    errores.push({ campo: null, mensaje: 'Agregá al menos un campo o confirmá que se relevará solo el núcleo fijo.' });
  }

  const vistas = new Map<string, number>();
  const campos: CampoPi[] = p.campos.map((c, i) => {
    const n = i + 1;
    const etiqueta = c.etiqueta.trim();
    const clave = c.clave.trim();
    if (etiqueta === '') errores.push({ campo: i, mensaje: `Completá la etiqueta del campo ${n}.` });
    else if (etiqueta.length > 200) errores.push({ campo: i, mensaje: `La etiqueta del campo ${n} admite hasta 200 caracteres.` });
    if (!CLAVE_PI_RE.test(clave)) {
      errores.push({ campo: i, mensaje: `La clave del campo ${n} solo admite minúsculas, números y guion bajo, sin espacios (hasta 60).` });
    } else if (vistas.has(clave)) {
      errores.push({ campo: i, mensaje: `La clave «${clave}» está repetida: cada campo necesita una clave única.` });
    } else vistas.set(clave, i);
    if (!TIPOS_CAMPO_PI.includes(c.tipo)) errores.push({ campo: i, mensaje: `Elegí el tipo de dato del campo ${n}.` });

    let opciones: string[] | null = null;
    if (DE_SELECCION.includes(c.tipo)) {
      const unicas = new Map<string, string>();
      for (const o of c.opciones ?? []) {
        const t = o.trim();
        if (t !== '' && !unicas.has(t.toLowerCase())) unicas.set(t.toLowerCase(), t.slice(0, 120));
      }
      opciones = [...unicas.values()];
      if (opciones.length < 2) errores.push({ campo: i, mensaje: `El campo ${n} necesita al menos 2 opciones distintas.` });
    }
    return { clave, etiqueta, tipo: c.tipo, opciones, obligatorio: c.obligatorio };
  });

  if (!p.declaracionPrivacidad) errores.push({ campo: null, mensaje: 'Confirmá la declaración de privacidad para publicar.' });
  return { titulo, campos, errores };
}

/** RNF-06: resumen de cambios respecto de la versión anterior, por clave. */
export function resumenCambiosPi(anterior: CampoPi[], nueva: CampoPi[]): { agregados: string[]; quitados: string[]; modificados: string[] } {
  const antes = new Map(anterior.map((c) => [c.clave, c]));
  const ahora = new Map(nueva.map((c) => [c.clave, c]));
  return {
    agregados: nueva.filter((c) => !antes.has(c.clave)).map((c) => c.clave),
    quitados: anterior.filter((c) => !ahora.has(c.clave)).map((c) => c.clave),
    modificados: nueva.filter((c) => antes.has(c.clave) && JSON.stringify(antes.get(c.clave)) !== JSON.stringify(c)).map((c) => c.clave),
  };
}

export interface PlantillaSugeridaPi {
  nivel: 'Inicial' | 'Primaria' | 'Secundaria';
  titulo: string;
  campos: CampoPi[];
}

const CLIMA: CampoPi = {
  clave: 'clima_aula',
  etiqueta: '¿Cómo describirías el clima del aula durante el juego?',
  tipo: 'single_choice',
  opciones: ['Tranquilo', 'Entusiasta', 'Disperso', 'Conflictivo'],
  obligatorio: false,
};
const TRABAJO_EQUIPO: CampoPi = { clave: 'trabajo_equipo', etiqueta: '¿Cómo fue el trabajo en equipo del grupo?', tipo: 'scale_1_5', opciones: null, obligatorio: true };
const VINCULO: CampoPi = { clave: 'vinculo_curricular', etiqueta: '¿El juego se vinculó con un contenido curricular?', tipo: 'boolean', opciones: null, obligatorio: false };
const habilidades = (opciones: string[]): CampoPi => ({
  clave: 'habilidades_observadas',
  etiqueta: '¿Qué habilidades se observaron en el grupo?',
  tipo: 'multi_choice',
  opciones,
  obligatorio: false,
});

/**
 * A2 · Plantillas sugeridas por nivel (propuestas y aprobadas por el usuario, 2026-12-04). Preguntas
 * grupales, sin repetir el núcleo fijo, con claves compartidas entre niveles (RN-25.2).
 */
export const PLANTILLAS_PI_SUGERIDAS: readonly PlantillaSugeridaPi[] = [
  {
    nivel: 'Inicial',
    titulo: 'Seguimiento PI — Nivel Inicial',
    campos: [
      { clave: 'participacion_grupo', etiqueta: '¿Cómo fue la participación general del grupo?', tipo: 'scale_1_5', opciones: null, obligatorio: true },
      { clave: 'respeto_turnos', etiqueta: '¿El grupo logró respetar los turnos de juego?', tipo: 'boolean', opciones: null, obligatorio: true },
      habilidades(['Cooperación', 'Comunicación', 'Atención sostenida', 'Motricidad fina', 'Seguimiento de consignas']),
      CLIMA,
      { clave: 'observacion_grupo', etiqueta: 'Observación breve sobre el grupo', tipo: 'short_text', opciones: null, obligatorio: false },
    ],
  },
  {
    nivel: 'Primaria',
    titulo: 'Seguimiento PI — Nivel Primario',
    campos: [
      TRABAJO_EQUIPO,
      { clave: 'resolucion_desacuerdos', etiqueta: '¿El grupo resolvió los desacuerdos por sí mismo?', tipo: 'boolean', opciones: null, obligatorio: true },
      habilidades(['Cooperación', 'Comunicación', 'Pensamiento estratégico', 'Tolerancia a la frustración', 'Respeto de reglas']),
      CLIMA,
      VINCULO,
    ],
  },
  {
    nivel: 'Secundaria',
    titulo: 'Seguimiento PI — Nivel Secundario',
    campos: [
      TRABAJO_EQUIPO,
      { clave: 'argumentacion', etiqueta: '¿Cómo fue la argumentación y el debate del grupo?', tipo: 'scale_1_5', opciones: null, obligatorio: true },
      habilidades(['Cooperación', 'Comunicación', 'Pensamiento estratégico', 'Liderazgo compartido', 'Tolerancia a la frustración']),
      CLIMA,
      VINCULO,
    ],
  },
];
