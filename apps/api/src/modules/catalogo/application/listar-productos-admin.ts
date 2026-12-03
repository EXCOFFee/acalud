import { ProductoAdminNoEncontrado } from '../domain/errores';
import type { ProductoAdmin } from '../domain/producto-admin';
import type { UnidadDeTrabajoCatalogoAdmin } from '../domain/ports/catalogo-admin.uow';
import type {
  FiltroProductosAdmin,
  PaginaProductosAdmin,
} from '../domain/ports/productos-admin.repository';

/** CU-30 paso 3: grilla del Backoffice (búsqueda por título/SKU, filtros por editorial, nivel y estado; incluye inactivos). */
export class ListarProductosAdmin {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(filtro: FiltroProductosAdmin): Promise<PaginaProductosAdmin> {
    return this.uow.transaccion((repos) => repos.productos.listar(filtro));
  }

  /** CU-30 paso 4: detalle completo para precargar el formulario de edición. */
  async detalle(id: string): Promise<ProductoAdmin> {
    return this.uow.transaccion(async (repos) => {
      const producto = await repos.productos.buscarPorId(id);
      if (producto === null) throw new ProductoAdminNoEncontrado();
      return producto;
    });
  }
}
