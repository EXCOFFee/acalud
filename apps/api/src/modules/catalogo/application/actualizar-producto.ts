import { ProductoAdminNoEncontrado } from '../domain/errores';
import type { UnidadDeTrabajoCatalogoAdmin } from '../domain/ports/catalogo-admin.uow';
import type { DatosProducto, ProductoAdmin } from '../domain/producto-admin';
import type { StorageProvider } from '../../../platform/storage/storage-provider.port';
import { validarReferencias } from './validar-producto';

const BUCKET_IMAGENES = 'productos';

/**
 * CU-30 (v2) · Edición de juego (formulario completo). No toca el stock (RN-30.2). Registra
 * product_updated con el antes/después (payload_diff); si se desactiva, también product_deactivated.
 */
export class ActualizarProducto {
  constructor(
    private readonly uow: UnidadDeTrabajoCatalogoAdmin,
    private readonly storage: StorageProvider,
  ) {}

  async ejecutar(id: string, input: DatosProducto & { adminId: string }): Promise<ProductoAdmin> {
    const { producto, imagenAnterior } = await this.uow.transaccion(async (repos) => {
      const anterior = await repos.productos.buscarPorId(id);
      if (anterior === null) throw new ProductoAdminNoEncontrado();
      const marcaPropia = await validarReferencias(repos, input);
      await repos.productos.actualizar(id, input, marcaPropia);
      await repos.productos.sincronizarEtiquetas(id, input);

      await repos.auditoria.registrar({
        tipo: 'product_updated',
        modulo: 'backoffice',
        sujetoTipo: 'products',
        sujetoId: id,
        actorId: input.adminId,
        datos: {
          antes: { sku: anterior.sku, titulo: anterior.titulo, precio: anterior.precio, activo: anterior.activo },
          despues: { sku: input.sku, titulo: input.titulo, precio: input.precio, activo: input.activo },
        },
      });
      if (anterior.activo && !input.activo) {
        await repos.auditoria.registrar({
          tipo: 'product_deactivated',
          modulo: 'backoffice',
          sujetoTipo: 'products',
          sujetoId: id,
          actorId: input.adminId,
        });
      }
      return { producto: (await repos.productos.buscarPorId(id))!, imagenAnterior: anterior.imagenUrl };
    });

    // Borrado best-effort de la imagen reemplazada (solo lo que subimos al bucket 'productos').
    if (imagenAnterior && imagenAnterior !== producto.imagenUrl) {
      const path = this.storage.extraerPathPropio(BUCKET_IMAGENES, imagenAnterior);
      if (path) void this.storage.eliminarArchivo(BUCKET_IMAGENES, path).catch(() => undefined);
    }
    return producto;
  }
}
