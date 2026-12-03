import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Param,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { ActualizarProducto } from '../../application/actualizar-producto';
import { CrearProducto } from '../../application/crear-producto';
import { DesactivarProducto } from '../../application/desactivar-producto';
import { ListarProductosAdmin } from '../../application/listar-productos-admin';
import { ReactivarProducto } from '../../application/reactivar-producto';
import { SubirImagenProducto } from '../../application/subir-imagen-producto';
import {
  ArchivoInvalido,
  EditorialNoVigente,
  ProductoAdminNoEncontrado,
  SkuDuplicado,
  TaxonomiaInexistente,
} from '../../domain/errores';
import type { DatosProducto, ProductoAdmin } from '../../domain/producto-admin';
import {
  type ListadoProductosAdminQuery,
  listadoProductosAdminSchema,
  type ProductoAdminBody,
  productoAdminSchema,
} from './admin-catalogo.esquemas';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapearError(error: unknown): never {
  if (error instanceof ProductoAdminNoEncontrado) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  if (error instanceof SkuDuplicado) {
    throw new HttpException({ title: 'Conflicto', detail: error.message }, 409); // A6
  }
  if (error instanceof EditorialNoVigente || error instanceof TaxonomiaInexistente || error instanceof ArchivoInvalido) {
    throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422);
  }
  throw error;
}

function aDatosProducto(b: ProductoAdminBody): DatosProducto {
  return {
    editorialId: b.editorial_id,
    sku: b.sku,
    titulo: b.titulo,
    descripcion: b.descripcion,
    imagenUrl: b.imagen_url ?? null,
    resumenPedagogico: b.resumen_pedagogico,
    notasContinuidad: b.notas_continuidad ?? null,
    tutorialUrl: b.tutorial_url ?? null,
    nivelesIds: b.niveles,
    materiasIds: b.materias,
    habilidadesIds: b.habilidades,
    edadMinima: b.edad_minima,
    edadMaxima: b.edad_maxima ?? null,
    jugadoresMin: b.jugadores_min,
    jugadoresMax: b.jugadores_max,
    duracionMinutos: b.duracion_minutos,
    pesoGramos: b.peso_gramos,
    largoCm: b.largo_cm ?? null,
    anchoCm: b.ancho_cm ?? null,
    altoCm: b.alto_cm ?? null,
    precio: b.precio,
    umbralMayorista: b.umbral_mayorista ?? null,
    descuentoMayoristaPct: b.descuento_mayorista_porcentaje ?? null,
    activo: b.activo,
  };
}

function aRespuesta(p: ProductoAdmin) {
  return {
    id: p.id,
    editorial_id: p.editorialId || null,
    editorial_nombre: p.editorialNombre,
    sku: p.sku || null,
    titulo: p.titulo,
    descripcion: p.descripcion,
    imagen_url: p.imagenUrl,
    resumen_pedagogico: p.resumenPedagogico || null,
    notas_continuidad: p.notasContinuidad,
    tutorial_url: p.tutorialUrl,
    niveles: p.nivelesIds,
    materias: p.materiasIds,
    habilidades: p.habilidadesIds,
    edad_minima: p.edadMinima || null,
    edad_maxima: p.edadMaxima,
    jugadores_min: p.jugadoresMin || null,
    jugadores_max: p.jugadoresMax || null,
    duracion_minutos: p.duracionMinutos || null,
    peso_gramos: p.pesoGramos || null,
    largo_cm: p.largoCm,
    ancho_cm: p.anchoCm,
    alto_cm: p.altoCm,
    precio: p.precio,
    umbral_mayorista: p.umbralMayorista,
    descuento_mayorista_porcentaje: p.descuentoMayoristaPct,
    stock: p.stock, // solo lectura (RN-30.2)
    activo: p.activo,
    creado_en: p.creadoEn,
    actualizado_en: p.actualizadoEn,
  };
}

/** CU-30 (v2) · ABM de catálogo — Juegos físicos (solo Administrador, A1). */
@Controller('admin/products')
@UseGuards(AuthGuard, AdminGuard)
export class AdminCatalogoController {
  constructor(
    private readonly listarProductos: ListarProductosAdmin,
    private readonly crearProducto: CrearProducto,
    private readonly actualizarProducto: ActualizarProducto,
    private readonly desactivarProducto: DesactivarProducto,
    private readonly reactivarProducto: ReactivarProducto,
    private readonly subirImagenProducto: SubirImagenProducto,
  ) {}

  // CU-19 ("Imagen del producto: subida de archivo"): sube antes de guardar el form, el
  // resultado se pega en el campo imagen_url igual que antes se pegaba una URL a mano.
  @Post('imagen')
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async subirImagen(@UploadedFile() archivo?: Express.Multer.File) {
    if (!archivo) throw new BadRequestException('Falta el archivo');
    try {
      return await this.subirImagenProducto.ejecutar(archivo.buffer, archivo.mimetype, archivo.size);
    } catch (error) {
      mapearError(error);
    }
  }

  @Get()
  async listar(@Query(new ZodValidationPipe(listadoProductosAdminSchema)) query: ListadoProductosAdminQuery) {
    const pagina = await this.listarProductos.ejecutar({
      q: query.q,
      editorialId: query.editorial_id,
      nivelId: query.nivel_id,
      activo: query.estado === undefined ? undefined : query.estado === 'activo',
      pagina: query.pagina,
      tamanio: query.tamanio,
    });
    return {
      datos: pagina.datos.map((p) => ({
        id: p.id,
        sku: p.sku,
        titulo: p.titulo,
        editorial_nombre: p.editorialNombre,
        precio: p.precio,
        stock: p.stock, // solo lectura (RN-30.2)
        activo: p.activo,
        umbral_mayorista: p.umbralMayorista,
        descuento_mayorista_porcentaje: p.descuentoMayoristaPct,
      })),
      paginacion: { pagina: query.pagina, tamanio: query.tamanio, total: pagina.total },
    };
  }

  // CU-30 paso 4: detalle completo, para precargar el formulario de edición.
  @Get(':product_id')
  async detalle(@Param('product_id') productId: string) {
    try {
      if (!UUID_RE.test(productId)) throw new ProductoAdminNoEncontrado();
      const producto = await this.listarProductos.detalle(productId);
      return aRespuesta(producto);
    } catch (error) {
      mapearError(error);
    }
  }

  @Post()
  async crear(
    @Req() req: RequestAutenticada,
    @Body(new ZodValidationPipe(productoAdminSchema)) body: ProductoAdminBody,
  ) {
    try {
      const producto = await this.crearProducto.ejecutar({
        ...aDatosProducto(body),
        adminId: req.autenticado!.id,
      });
      return aRespuesta(producto);
    } catch (error) {
      mapearError(error);
    }
  }

  @Put(':product_id')
  async actualizar(
    @Param('product_id') productId: string,
    @Req() req: RequestAutenticada,
    @Body(new ZodValidationPipe(productoAdminSchema)) body: ProductoAdminBody,
  ) {
    try {
      if (!UUID_RE.test(productId)) throw new ProductoAdminNoEncontrado();
      const producto = await this.actualizarProducto.ejecutar(productId, {
        ...aDatosProducto(body),
        adminId: req.autenticado!.id,
      });
      return aRespuesta(producto);
    } catch (error) {
      mapearError(error);
    }
  }

  @Delete(':product_id')
  async desactivar(@Param('product_id') productId: string, @Req() req: RequestAutenticada) {
    try {
      if (!UUID_RE.test(productId)) throw new ProductoAdminNoEncontrado();
      const producto = await this.desactivarProducto.ejecutar(productId, req.autenticado!.id);
      return aRespuesta(producto);
    } catch (error) {
      mapearError(error);
    }
  }

  // F2: inverso de `desactivar` — endpoint dedicado, no un campo en el body de PUT (que exige
  // el formulario completo vía `productoAdminSchema`).
  @Post(':product_id/reactivar')
  async reactivar(@Param('product_id') productId: string, @Req() req: RequestAutenticada) {
    try {
      if (!UUID_RE.test(productId)) throw new ProductoAdminNoEncontrado();
      const producto = await this.reactivarProducto.ejecutar(productId, req.autenticado!.id);
      return aRespuesta(producto);
    } catch (error) {
      mapearError(error);
    }
  }
}
