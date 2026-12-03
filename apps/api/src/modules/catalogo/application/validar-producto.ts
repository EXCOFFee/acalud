import { EditorialNoVigente, TaxonomiaInexistente } from '../domain/errores';
import type { ReposCatalogoAdmin } from '../domain/ports/catalogo-admin.uow';
import type { DatosProducto } from '../domain/producto-admin';

/**
 * CU-30 paso 8: lo que solo la base puede confirmar — editorial vigente y que existan los
 * niveles, materias y habilidades elegidos. Devuelve si la editorial es la marca propia, que se
 * copia al producto para el código v1 que todavía lee products.is_own_brand.
 */
export async function validarReferencias(repos: ReposCatalogoAdmin, d: DatosProducto): Promise<boolean> {
  const editorial = await repos.productos.editorialVigente(d.editorialId);
  if (editorial === null) throw new EditorialNoVigente();
  if ((await repos.productos.contarExistentes('levels', d.nivelesIds)) !== d.nivelesIds.length) {
    throw new TaxonomiaInexistente('niveles educativos');
  }
  if ((await repos.productos.contarExistentes('subjects', d.materiasIds)) !== d.materiasIds.length) {
    throw new TaxonomiaInexistente('materias');
  }
  if ((await repos.productos.contarExistentes('soft_skills', d.habilidadesIds)) !== d.habilidadesIds.length) {
    throw new TaxonomiaInexistente('habilidades blandas');
  }
  return editorial.marcaPropia;
}
