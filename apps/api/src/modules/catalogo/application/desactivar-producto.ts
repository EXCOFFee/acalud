import { ProductoAdminNoEncontrado } from '../domain/errores';
import type { UnidadDeTrabajoCatalogoAdmin } from '../domain/ports/catalogo-admin.uow';
import type { ProductoAdmin } from '../domain/producto-admin';

/**
 * CU-30 A5 · Baja lógica (RN-30.3): is_active = false, nunca DELETE físico. Pedidos, ejemplares en
 * comodato, sesiones del PI y reseñas quedan intactos.
 */
export class DesactivarProducto {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(id: string, adminId: string): Promise<ProductoAdmin> {
    return this.uow.transaccion(async (repos) => {
      if (!(await repos.productos.cambiarEstado(id, false))) throw new ProductoAdminNoEncontrado();
      await repos.auditoria.registrar({
        tipo: 'product_deactivated',
        modulo: 'backoffice',
        sujetoTipo: 'products',
        sujetoId: id,
        actorId: adminId,
      });
      return (await repos.productos.buscarPorId(id))!;
    });
  }
}
