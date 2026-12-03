import { Body, Controller, Get, HttpException, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { GuardarEditorial, ListarEditorialesAdmin } from '../../application/editoriales-admin';
import type { EditorialAdmin } from '../../domain/editorial-admin';
import {
  EditorialConProductosActivos,
  EditorialNoEncontrada,
  NombreEditorialDuplicado,
  SlugEditorialDuplicado,
} from '../../domain/errores';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PROBLEMA_EDITORIAL_CON_PRODUCTOS = 'urn:acalud:problema:editorial-con-productos';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const urlHttp = z
  .string()
  .trim()
  .max(500)
  .url('Ingresá una URL válida.')
  .refine((u) => /^https?:\/\//i.test(u), 'La URL debe empezar con http:// o https://');

/** Cuerpo de alta/edición (CU-30 A2). Sin URL de compra externa (RN-07). */
const editorialSchema = z.object({
  nombre: z.string().trim().min(1).max(150),
  slug: z.string().trim().toLowerCase().max(160).regex(SLUG_RE, 'Solo minúsculas, números y guiones (ej.: ruibal-juegos).'),
  descripcion: z.string().trim().min(1).max(4000),
  logo_url: urlHttp.nullish(),
  email_contacto: z.string().trim().email().max(255).nullish(),
  margen_mayorista_pct: z.number().min(0).max(100).nullish(),
  marca_propia: z.boolean().default(false),
  activa: z.boolean().default(true),
  confirmar_con_productos_activos: z.boolean().default(false),
});
type EditorialBody = z.infer<typeof editorialSchema>;

const listadoSchema = z.object({
  q: z.string().trim().max(100).optional(),
  activa: z.enum(['true', 'false']).optional(),
});
type ListadoQuery = z.infer<typeof listadoSchema>;

function aDto(e: EditorialAdmin) {
  return {
    id: e.id,
    nombre: e.nombre,
    slug: e.slug,
    descripcion: e.descripcion,
    logo_url: e.logoUrl,
    email_contacto: e.emailContacto,
    margen_mayorista_pct: e.margenMayoristaPct,
    marca_propia: e.marcaPropia,
    activa: e.activa,
    productos_activos: e.productosActivos,
  };
}

function mapearError(error: unknown): never {
  if (error instanceof EditorialNoEncontrada) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  if (error instanceof NombreEditorialDuplicado || error instanceof SlugEditorialDuplicado) {
    throw new HttpException({ title: 'Conflicto', detail: error.message }, 409);
  }
  if (error instanceof EditorialConProductosActivos) {
    throw new HttpException(
      { type: PROBLEMA_EDITORIAL_CON_PRODUCTOS, title: 'Editorial con productos activos', detail: error.message },
      409,
    );
  }
  throw error;
}

function datos(body: EditorialBody) {
  return {
    nombre: body.nombre,
    slug: body.slug,
    descripcion: body.descripcion,
    logoUrl: body.logo_url ?? null,
    emailContacto: body.email_contacto ?? null,
    margenMayoristaPct: body.margen_mayorista_pct ?? null,
    marcaPropia: body.marca_propia,
    activa: body.activa,
  };
}

/** CU-30 (v2) A2 · ABM de Editoriales Aliadas y marca propia (solo Administrador). */
@Controller('admin/editoriales')
@UseGuards(AuthGuard, AdminGuard)
export class AdminEditorialesController {
  constructor(
    private readonly listarEditoriales: ListarEditorialesAdmin,
    private readonly guardarEditorial: GuardarEditorial,
  ) {}

  @Get()
  async listar(@Query(new ZodValidationPipe(listadoSchema)) query: ListadoQuery) {
    const lista = await this.listarEditoriales.ejecutar({
      texto: query.q || undefined,
      activa: query.activa === undefined ? undefined : query.activa === 'true',
    });
    return { editoriales: lista.map(aDto) };
  }

  @Post()
  async crear(@Req() req: RequestAutenticada, @Body(new ZodValidationPipe(editorialSchema)) body: EditorialBody) {
    try {
      const e = await this.guardarEditorial.ejecutar({
        datos: datos(body),
        confirmarConProductosActivos: body.confirmar_con_productos_activos,
        adminId: req.autenticado!.id,
      });
      return { editorial: aDto(e) };
    } catch (error) {
      mapearError(error);
    }
  }

  @Put(':editorial_id')
  async actualizar(
    @Req() req: RequestAutenticada,
    @Param('editorial_id') editorialId: string,
    @Body(new ZodValidationPipe(editorialSchema)) body: EditorialBody,
  ) {
    try {
      if (!UUID_RE.test(editorialId)) throw new EditorialNoEncontrada();
      const e = await this.guardarEditorial.ejecutar({
        id: editorialId,
        datos: datos(body),
        confirmarConProductosActivos: body.confirmar_con_productos_activos,
        adminId: req.autenticado!.id,
      });
      return { editorial: aDto(e) };
    } catch (error) {
      mapearError(error);
    }
  }
}
