/** CU-25 (v2) · Plantillas versionadas del cuestionario del Proyecto Institucional. */
export type TipoCampoPi = 'scale_1_5' | 'single_choice' | 'multi_choice' | 'boolean' | 'short_text';

export interface CampoPi {
  clave: string;
  etiqueta: string;
  tipo: TipoCampoPi;
  /** Solo en single_choice / multi_choice (RN-25.1). */
  opciones: string[] | null;
  obligatorio: boolean;
}

export interface VersionPi {
  id: string;
  version: number;
  titulo: string;
  activa: boolean;
  creadaEn: Date;
  autor: string | null;
  /** A6: sesiones registradas con esta versión (game_sessions.template_id). */
  sesiones: number;
  cantidadCampos: number;
}

export interface CuestionarioPiRepository {
  /** Paso 3: todas las versiones de la escuela (la activa y el historial), la más nueva primero. */
  versiones(institucionId: string): Promise<VersionPi[]>;
  /** Paso 3 / A6: campos de una versión por display_order. */
  campos(plantillaId: string): Promise<CampoPi[]>;
  /** Paso 10 (RNF-03): bloquea la escuela y devuelve la versión activa (null si no hay ninguna). */
  bloquearYVersionActiva(institucionId: string): Promise<{ id: string; version: number } | null>;
  /** Paso 10: desactiva la vigente, inserta la nueva (MAX+1) con sus campos. Devuelve id y número. */
  publicar(p: { institucionId: string; miembroId: string; titulo: string; campos: CampoPi[] }): Promise<{ id: string; version: number }>;
}
