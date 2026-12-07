import { AdminPaquetesController } from './http/admin-paquetes.controller';
import { AdminInventarioController } from './http/admin-inventario.controller';
import {
  CancelarCompra,
  DarDeBajaEjemplar,
  ReasignarAComodato,
  ReasignarARetail,
  RecibirCompra,
  RegistrarCompra,
  VerCompraAdmin,
  VerComprasAdmin,
  VerFlota,
  VerStockSegregado,
} from '../application/inventario-admin';
import { GuardarPaquete, ListarPaquetesAdmin } from '../application/paquetes-admin';
import { AdminTaxonomiaController } from './http/admin-taxonomia.controller';
import { EliminarTerminoTaxonomia, GuardarTerminoTaxonomia, VerTaxonomia } from '../application/taxonomia-admin';
import { AdminEditorialesController } from './http/admin-editoriales.controller';
import { GuardarEditorial, ListarEditorialesAdmin } from '../application/editoriales-admin';
import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../../platform/db/pg.module';
import { ListarJuegos } from '../application/listar-juegos';
import { VerFiltrosCatalogo, VerJuego, VerJuegosSimilares } from '../application/ver-juego';
import { CATALOGO_REPOSITORY, type CatalogoRepository } from '../domain/ports/catalogo.repository';
import { CatalogoController } from './http/catalogo.controller';
import { CatalogoRepositoryPg } from './persistencia/catalogo.repository.pg';
import { STORAGE_PROVIDER, type StorageProvider } from '../../../platform/storage/storage-provider.port';
import { ActualizarProducto } from '../application/actualizar-producto';
import { CrearProducto } from '../application/crear-producto';
import { DesactivarProducto } from '../application/desactivar-producto';
import { ListarProductosAdmin } from '../application/listar-productos-admin';
import { ReactivarProducto } from '../application/reactivar-producto';
import {
  UOW_CATALOGO_ADMIN,
  type UnidadDeTrabajoCatalogoAdmin,
} from '../domain/ports/catalogo-admin.uow';
import { UnidadDeTrabajoCatalogoAdminPg } from './persistencia/unidad-de-trabajo-admin.pg';
import { AdminCatalogoController } from './http/admin-catalogo.controller';
import { SubirImagenProducto } from '../application/subir-imagen-producto';
import { ListarEditoriales } from '../application/listar-editoriales';
import { VerEditorial } from '../application/ver-editorial';
import { EDITORIALES_REPOSITORY, type EditorialesRepository } from '../domain/ports/editoriales.repository';
import { EditorialesRepositoryPg } from './persistencia/editoriales.repository.pg';
import { EditorialesController } from './http/editoriales.controller';
import { GuardarFavorito } from '../application/guardar-favorito';
import { VerMisFavoritos } from '../application/ver-mis-favoritos';
import { EliminarFavorito } from '../application/eliminar-favorito';
import { FAVORITOS_REPOSITORY, type FavoritosRepository } from '../domain/ports/favoritos.repository';
import { FavoritosRepositoryPg } from './persistencia/favoritos.repository.pg';
import { FavoritosController } from './http/favoritos.controller';

/**
 * BC2 · Catálogo (read-only, CU-006). Cablea el puerto de lectura con su adapter PG; los casos
 * de uso son clases framework-agnósticas instanciadas por `useFactory` (ADR-002).
 */
@Module({
  controllers: [
    CatalogoController,
    AdminCatalogoController,
    AdminEditorialesController,
    AdminTaxonomiaController,
    AdminPaquetesController,
    AdminInventarioController,
    EditorialesController,
    FavoritosController,
  ],
  providers: [
    {
      provide: CATALOGO_REPOSITORY,
      useFactory: (pool: Pool): CatalogoRepository => new CatalogoRepositoryPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: ListarJuegos,
      useFactory: (repo: CatalogoRepository): ListarJuegos => new ListarJuegos(repo),
      inject: [CATALOGO_REPOSITORY],
    },
    { provide: VerJuego, useFactory: (repo: CatalogoRepository): VerJuego => new VerJuego(repo), inject: [CATALOGO_REPOSITORY] },
    { provide: VerJuegosSimilares, useFactory: (repo: CatalogoRepository): VerJuegosSimilares => new VerJuegosSimilares(repo), inject: [CATALOGO_REPOSITORY] },
    { provide: VerFiltrosCatalogo, useFactory: (repo: CatalogoRepository): VerFiltrosCatalogo => new VerFiltrosCatalogo(repo), inject: [CATALOGO_REPOSITORY] },
    {
      provide: UOW_CATALOGO_ADMIN,
      useFactory: (pool: Pool): UnidadDeTrabajoCatalogoAdmin => new UnidadDeTrabajoCatalogoAdminPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: ListarProductosAdmin,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): ListarProductosAdmin => new ListarProductosAdmin(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: CrearProducto,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): CrearProducto => new CrearProducto(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: ActualizarProducto,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin, storage: StorageProvider): ActualizarProducto =>
        new ActualizarProducto(uow, storage),
      inject: [UOW_CATALOGO_ADMIN, STORAGE_PROVIDER],
    },
    {
      provide: DesactivarProducto,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): DesactivarProducto => new DesactivarProducto(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: ReactivarProducto,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): ReactivarProducto => new ReactivarProducto(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    // CU-30 (v2) A4 · Paquetes base B2B.
    {
      provide: ReasignarAComodato,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): ReasignarAComodato => new ReasignarAComodato(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: ReasignarARetail,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): ReasignarARetail => new ReasignarARetail(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: DarDeBajaEjemplar,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): DarDeBajaEjemplar => new DarDeBajaEjemplar(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: RegistrarCompra,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): RegistrarCompra => new RegistrarCompra(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: RecibirCompra,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): RecibirCompra => new RecibirCompra(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: CancelarCompra,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): CancelarCompra => new CancelarCompra(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: VerComprasAdmin,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): VerComprasAdmin => new VerComprasAdmin(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: VerCompraAdmin,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): VerCompraAdmin => new VerCompraAdmin(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: VerStockSegregado,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): VerStockSegregado => new VerStockSegregado(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: VerFlota,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): VerFlota => new VerFlota(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: ListarPaquetesAdmin,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): ListarPaquetesAdmin => new ListarPaquetesAdmin(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: GuardarPaquete,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): GuardarPaquete => new GuardarPaquete(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    // CU-30 (v2) A3 · Taxonomía pedagógica.
    {
      provide: VerTaxonomia,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): VerTaxonomia => new VerTaxonomia(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: GuardarTerminoTaxonomia,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): GuardarTerminoTaxonomia => new GuardarTerminoTaxonomia(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: EliminarTerminoTaxonomia,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): EliminarTerminoTaxonomia => new EliminarTerminoTaxonomia(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    // CU-30 (v2) A2 · ABM de editoriales.
    {
      provide: ListarEditorialesAdmin,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): ListarEditorialesAdmin => new ListarEditorialesAdmin(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: GuardarEditorial,
      useFactory: (uow: UnidadDeTrabajoCatalogoAdmin): GuardarEditorial => new GuardarEditorial(uow),
      inject: [UOW_CATALOGO_ADMIN],
    },
    {
      provide: SubirImagenProducto,
      useFactory: (storage: StorageProvider): SubirImagenProducto => new SubirImagenProducto(storage),
      inject: [STORAGE_PROVIDER],
    },
    {
      provide: EDITORIALES_REPOSITORY,
      useFactory: (pool: Pool): EditorialesRepository => new EditorialesRepositoryPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: ListarEditoriales,
      useFactory: (repo: EditorialesRepository): ListarEditoriales => new ListarEditoriales(repo),
      inject: [EDITORIALES_REPOSITORY],
    },
    {
      provide: VerEditorial,
      useFactory: (repo: EditorialesRepository): VerEditorial => new VerEditorial(repo),
      inject: [EDITORIALES_REPOSITORY],
    },
    {
      provide: FAVORITOS_REPOSITORY,
      useFactory: (pool: Pool): FavoritosRepository => new FavoritosRepositoryPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: GuardarFavorito,
      useFactory: (repo: FavoritosRepository): GuardarFavorito => new GuardarFavorito(repo),
      inject: [FAVORITOS_REPOSITORY],
    },
    {
      provide: VerMisFavoritos,
      useFactory: (repo: FavoritosRepository): VerMisFavoritos => new VerMisFavoritos(repo),
      inject: [FAVORITOS_REPOSITORY],
    },
    {
      provide: EliminarFavorito,
      useFactory: (repo: FavoritosRepository): EliminarFavorito => new EliminarFavorito(repo),
      inject: [FAVORITOS_REPOSITORY],
    },
  ],
})
export class CatalogoModule {}
