import type { UnidadDeTrabajoCatalogoAdmin } from '../domain/ports/catalogo-admin.uow';
import type { DatosProducto, ProductoAdmin } from '../domain/producto-admin';
import { validarReferencias } from './validar-producto';

/**
 * CU-30 (v2) · Alta de juego. Una transacción (paso 9): producto (stock 0, RN-30.2), etiquetas
 * pedagógicas y auditoría product_created (module backoffice).
 */
export class CrearProducto {
  constructor(private readonly uow: UnidadDeTrabajoCatalogoAdmin) {}

  async ejecutar(input: DatosProducto & { adminId: string }): Promise<ProductoAdmin> {
    return this.uow.transaccion(async (repos) => {
      const marcaPropia = await validarReferencias(repos, input);
      const id = await repos.productos.crear(input, marcaPropia);
      await repos.productos.sincronizarEtiquetas(id, input);
      await repos.auditoria.registrar({
        tipo: 'product_created',
        modulo: 'backoffice',
        sujetoTipo: 'products',
        sujetoId: id,
        actorId: input.adminId,
        datos: { sku: input.sku, titulo: input.titulo, precio: input.precio },
      });
      return (await repos.productos.buscarPorId(id))!;
    });
  }
}
