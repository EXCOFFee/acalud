import { EditorialNoEncontrada } from '../domain/errores';
import type { EditorialDetalle } from '../domain/editorial';
import type { EditorialesRepository } from '../domain/ports/editoriales.repository';

/** CU-08 paso 5. A3 si el slug no existe o la editorial no está activa. */
export class VerEditorial {
  constructor(private readonly repo: EditorialesRepository) {}

  async ejecutar(slug: string): Promise<EditorialDetalle> {
    const editorial = await this.repo.obtenerPorSlug(slug);
    if (editorial === null) throw new EditorialNoEncontrada();
    return editorial;
  }
}
