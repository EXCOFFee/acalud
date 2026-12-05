import type { EditorialDetalle, EditorialResumen, FiltroEditoriales } from '../editorial';

/** Puerto de lectura del directorio de editoriales (CU-08). Solo activas; no escribe nada. */
export interface EditorialesRepository {
  /** Paso 2: la marca propia primero, después las aliadas por nombre. */
  listar(filtro: FiltroEditoriales): Promise<EditorialResumen[]>;
  /** null si el slug no existe o la editorial no está activa (A3). */
  obtenerPorSlug(slug: string): Promise<EditorialDetalle | null>;
}

export const EDITORIALES_REPOSITORY = Symbol('EditorialesRepository');
