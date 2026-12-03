/** CU-30 A3 (v2) · Taxonomía pedagógica: niveles (solo lectura), materias y habilidades blandas. */
export type TipoTaxonomia = 'materia' | 'habilidad';

export interface NivelTaxonomia {
  id: string;
  nombre: string;
  /** RN-08: protegido, no se edita desde el ABM. */
  habilitadoB2b: boolean;
  orden: number;
}

export interface TerminoTaxonomia {
  id: string;
  nombre: string;
  /** Solo habilidades blandas (soft_skills.description). */
  descripcion: string | null;
  /** Juegos que lo usan (para informar antes de un borrado). */
  juegos: string[];
  /** Perfiles docentes que lo usan (v2 y la columna v1 de materia). */
  perfiles: number;
}

export interface TaxonomiaAdminRepository {
  niveles(): Promise<NivelTaxonomia[]>;
  listar(tipo: TipoTaxonomia): Promise<TerminoTaxonomia[]>;
  buscar(tipo: TipoTaxonomia, id: string): Promise<TerminoTaxonomia | null>;
  /** Lanza NombreTaxonomiaDuplicado si ya existe. */
  crear(tipo: TipoTaxonomia, nombre: string, descripcion: string | null): Promise<string>;
  actualizar(tipo: TipoTaxonomia, id: string, nombre: string, descripcion: string | null): Promise<void>;
  eliminar(tipo: TipoTaxonomia, id: string): Promise<void>;
}
