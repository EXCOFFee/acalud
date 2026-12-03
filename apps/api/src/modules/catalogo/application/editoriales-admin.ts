import { EditorialConProductosActivos, EditorialNoEncontrada } from '../domain/errores';
import type { DatosEditorial, EditorialAdmin } from '../domain/editorial-admin';
import type { UnidadDeTrabajoCatalogoAdmin } from '../domain/ports/catalogo-admin.uow';

/** CU-30 A2 · Listado de editoriales para el Backoffice (incluye datos internos). */
export class ListarEditorialesAdmin {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(filtro: { texto?: string | undefined; activa?: boolean | undefined }): Promise<EditorialAdmin[]> {
    return this.uow.transaccion((repos) => repos.editoriales.listar(filtro));
  }
}

/**
 * CU-30 A2 · Alta o edición de editorial. "Desactivación segura": si pasa a inactiva teniendo
 * títulos publicados, se rechaza salvo que el Administrador lo confirme.
 */
export class GuardarEditorial {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(input: {
    id?: string | undefined;
    datos: DatosEditorial;
    confirmarConProductosActivos: boolean;
    adminId: string;
  }): Promise<EditorialAdmin> {
    return this.uow.transaccion(async (repos) => {
      let id = input.id;
      if (id === undefined) {
        id = await repos.editoriales.crear(input.datos);
        await repos.auditoria.registrar({
          tipo: 'editorial_created',
          modulo: 'backoffice',
          sujetoTipo: 'editorial_partners',
          sujetoId: id,
          actorId: input.adminId,
          datos: { nombre: input.datos.nombre, slug: input.datos.slug },
        });
      } else {
        const actual = await repos.editoriales.buscar(id, true);
        if (actual === null) throw new EditorialNoEncontrada();
        const seDesactiva = actual.activa && !input.datos.activa;
        if (seDesactiva && actual.productosActivos > 0 && !input.confirmarConProductosActivos) {
          throw new EditorialConProductosActivos(actual.productosActivos);
        }
        await repos.editoriales.actualizar(id, input.datos);
        await repos.auditoria.registrar({
          tipo: 'editorial_updated',
          modulo: 'backoffice',
          sujetoTipo: 'editorial_partners',
          sujetoId: id,
          actorId: input.adminId,
          datos: { antes: { nombre: actual.nombre, activa: actual.activa }, despues: { nombre: input.datos.nombre, activa: input.datos.activa } },
        });
      }
      return (await repos.editoriales.buscar(id))!;
    });
  }
}
