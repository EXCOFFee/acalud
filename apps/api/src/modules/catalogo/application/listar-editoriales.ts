import type { EditorialResumen, FiltroEditoriales } from '../domain/editorial';
import type { EditorialesRepository } from '../domain/ports/editoriales.repository';

/** CU-08 pasos 2–3 (el vacío del A1 lo resuelve la pantalla: es una lista vacía, no un error). */
export class ListarEditoriales {
  constructor(private readonly repo: EditorialesRepository) {}

  async ejecutar(filtro: FiltroEditoriales): Promise<EditorialResumen[]> {
    return this.repo.listar(filtro);
  }
}
