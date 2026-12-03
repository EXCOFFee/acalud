import type { DatosEditorial, EditorialAdmin } from '../editorial-admin';

/** CU-30 A2 · ABM de editoriales sobre `editorial_partners`. Sin URL de compra externa (RN-07). */
export interface EditorialesAdminRepository {
  listar(filtro: { texto?: string | undefined; activa?: boolean | undefined }): Promise<EditorialAdmin[]>;
  buscar(id: string, bloquear?: boolean): Promise<EditorialAdmin | null>;
  /** Lanza NombreEditorialDuplicado / SlugEditorialDuplicado si choca con otra. */
  crear(datos: DatosEditorial): Promise<string>;
  actualizar(id: string, datos: DatosEditorial): Promise<void>;
}
