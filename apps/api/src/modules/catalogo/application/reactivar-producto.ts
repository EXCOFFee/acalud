import { ProductoAdminNoEncontrado } from '../domain/errores';
import type { UnidadDeTrabajoCatalogoAdmin } from '../domain/ports/catalogo-admin.uow';
import type { ProductoAdmin } from '../domain/producto-admin';

/**
 * Reactivar un juego desactivado (inverso de A5). CU-30 lo contempla como el "Activar" de las
 * acciones de la grilla (paso 3: "Activar/Desactivar").
 */
export class ReactivarProducto {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(id: string, adminId: string): Promise<ProductoAdmin> {
    return this.uow.transaccion(async (repos) => {
      if (!(await repos.productos.cambiarEstado(id, true))) throw new ProductoAdminNoEncontrado();
      await repos.auditoria.registrar({
        tipo: 'product_updated',
        modulo: 'backoffice',
        sujetoTipo: 'products',
        sujetoId: id,
        actorId: adminId,
        datos: { activo: true },
      });
      return (await repos.productos.buscarPorId(id))!;
    });
  }
}
