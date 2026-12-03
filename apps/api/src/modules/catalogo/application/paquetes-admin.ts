import { PaqueteNoEncontrado, ProductoNoDisponibleEnPaquete } from '../domain/errores';
import type { UnidadDeTrabajoCatalogoAdmin } from '../domain/ports/catalogo-admin.uow';
import type { DatosPaquete, PaqueteAdmin } from '../domain/ports/paquetes-admin.repository';

/** CU-30 A4 · Paquetes base de ludoteca para el Backoffice. */
export class ListarPaquetesAdmin {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(): Promise<PaqueteAdmin[]> {
    return this.uow.transaccion((repos) => repos.paquetes.listar());
  }
}

/**
 * CU-30 A4 · Alta o edición en una transacción: paquete, composición (ludoteca_package_items) y
 * auditoría. Nivel B2B (RN-08, trigger) y juegos activos; la baja es lógica (activo = false).
 */
export class GuardarPaquete {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(input: { id?: string | undefined; datos: DatosPaquete; adminId: string }): Promise<PaqueteAdmin> {
    return this.uow.transaccion(async (repos) => {
      const ids = input.datos.items.map((i) => i.productoId);
      if ((await repos.paquetes.contarProductosActivos(ids)) !== ids.length) throw new ProductoNoDisponibleEnPaquete();

      let id = input.id;
      if (id === undefined) {
        id = await repos.paquetes.crear(input.datos);
      } else if (!(await repos.paquetes.actualizar(id, input.datos))) {
        throw new PaqueteNoEncontrado();
      }
      await repos.paquetes.reemplazarItems(id, input.datos.items);
      await repos.auditoria.registrar({
        tipo: input.id === undefined ? 'package_created' : 'package_updated',
        modulo: 'backoffice',
        sujetoTipo: 'ludoteca_packages',
        sujetoId: id,
        actorId: input.adminId,
        datos: { nombre: input.datos.nombre, activo: input.datos.activo, juegos: input.datos.items.length },
      });
      return (await repos.paquetes.buscar(id))!;
    });
  }
}
