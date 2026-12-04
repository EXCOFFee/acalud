/**
 * CU-28 (v2) · Motor analítico del Dashboard del PI. Solo lectura. Es el mismo motor que usa la
 * exportación (CU-29, RN-28.2 / RNF-07): mismos filtros, mismos cálculos.
 */
import type { EstadoSuscripcion } from './suscripcion.repository';
import type { TipoCampoPi } from './cuestionario-pi.repository';

/** Sección 1: filtros ya resueltos (suscripción elegida y rango con fechas YYYY-MM-DD). */
export interface FiltroDashboard {
  suscripcionId: string;
  desde: string;
  hasta: string;
  nivelId: string | null;
  productoId: string | null;
  docenteMiembroId: string | null;
  plantillaId: string | null;
}

export interface OpcionesDashboard {
  suscripciones: { id: string; estado: EstadoSuscripcion; creada: Date }[];
  niveles: { id: string; nombre: string }[];
  juegos: { id: string; titulo: string }[];
  docentes: { id: string; nombre: string }[];
  plantillas: { id: string; version: number; titulo: string }[];
}

/** Sección 2. */
export interface KpisDashboard {
  sesiones: number;
  alumnos: number;
  minutos: number;
  satisfaccionPromedio: number | null;
  docentes: number;
  prestamos: number;
  /** Ejemplares de la suscripción (asignados hoy o prestados alguna vez en ella). */
  ejemplares: number;
}

/** Sección 3. */
export interface GraficosDashboard {
  evolucion: { mes: string; sesiones: number; prestamos: number }[];
  juegos: { id: string; titulo: string; sesiones: number; satisfaccionPromedio: number }[];
  habilidades: { nombre: string; sesiones: number }[];
  flota: { condicion: Record<'intact' | 'incomplete' | 'damaged' | 'retired', number>; prestamosAbiertos: number; prestamosDevueltos: number };
}

/** Sección 4: un indicador consolidado por (field_key, field_type), o por campo si se eligió una versión (A4). */
export interface IndicadorPi {
  clave: string;
  etiqueta: string;
  tipo: TipoCampoPi;
  /** Versiones del cuestionario en las que estuvo el campo (A4). */
  versiones: number[];
  /** Sesiones con respuesta (n). */
  n: number;
  promedio: number | null;
  distribucion: { valor: string; cantidad: number }[];
  textos: { fecha: string; texto: string }[];
}

/** Sección 4, datos crudos: un campo de una versión y una respuesta de una sesión filtrada. */
export interface CampoDeVersion {
  id: string;
  clave: string;
  etiqueta: string;
  tipo: TipoCampoPi;
  opciones: string[] | null;
  version: number;
  orden: number;
}

export interface RespuestaDeSesion {
  campoId: string;
  fecha: string;
  numero: number | null;
  texto: string | null;
  booleano: boolean | null;
  lista: string[] | null;
}

/** Sección 5. */
export interface FilaSesionDashboard {
  id: string;
  fecha: string;
  docente: string | null;
  titulo: string;
  curso: string;
  alumnos: number;
  duracion: number;
  satisfaccion: number;
}

/** CU-29: datos para la exportación (membrete, sesiones completas, respuestas y rotación por ejemplar). */
export interface MembreteInstitucion {
  nombre: string;
  cuit: string;
  gestion: 'estatal' | 'privada' | null;
}

export interface SesionExportable extends FilaSesionDashboard {
  version: number;
}

export interface RespuestaExportable {
  sesionId: string;
  clave: string;
  tipo: TipoCampoPi;
  numero: number | null;
  texto: string | null;
  booleano: boolean | null;
  lista: string[] | null;
}

export interface RotacionEjemplar {
  codigo: string;
  titulo: string;
  prestamos: number;
  condicion: string;
  ubicacion: string;
}

export type OrdenTabla = 'fecha' | 'satisfaccion' | 'alumnos' | 'duracion';

export interface DashboardPiRepository {
  /** Paso 2: suscripciones de la escuela, la más reciente primero. */
  suscripciones(institucionId: string): Promise<{ id: string; estado: EstadoSuscripcion; creada: Date }[]>;
  opciones(institucionId: string, suscripcionId: string): Promise<Omit<OpcionesDashboard, 'suscripciones'>>;
  kpis(f: FiltroDashboard): Promise<KpisDashboard>;
  graficos(f: FiltroDashboard): Promise<GraficosDashboard>;
  /** Sección 4: campos de las versiones usadas en las sesiones filtradas y sus respuestas (se consolidan en el dominio). */
  respuestasPi(f: FiltroDashboard): Promise<{ campos: CampoDeVersion[]; respuestas: RespuestaDeSesion[] }>;
  sesiones(f: FiltroDashboard, orden: OrdenTabla, ascendente: boolean, pagina: number, limite: number): Promise<FilaSesionDashboard[]>;
  /** CU-29 PDF: encabezado institucional. */
  membrete(institucionId: string): Promise<MembreteInstitucion>;
  /** CU-29 Excel hoja 2: todas las sesiones filtradas (sin paginar), las más recientes primero. */
  sesionesCompletas(f: FiltroDashboard): Promise<SesionExportable[]>;
  /** CU-29 Excel hoja 2 (RN-05): respuestas de las sesiones filtradas con su clave. */
  respuestasPorSesion(f: FiltroDashboard): Promise<RespuestaExportable[]>;
  /** CU-29 Excel hoja 4: préstamos del período y estado actual por ejemplar. */
  rotacionPorEjemplar(f: FiltroDashboard): Promise<RotacionEjemplar[]>;
}
