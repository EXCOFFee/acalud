import { Controller, Get, HttpException, Param, Query } from '@nestjs/common';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { ListarEditoriales } from '../../application/listar-editoriales';
import { VerEditorial } from '../../application/ver-editorial';
import type { EditorialResumen } from '../../domain/editorial';
import { EditorialNoEncontrada } from '../../domain/errores';
import { type ListadoEditorialesQuery, listadoEditorialesQuerySchema, SLUG_SEGURO } from './editoriales.esquemas';

/** Forma pública de una editorial. Es una lista cerrada: lo interno no tiene por dónde salir (RN-08.2). */
function aDto(e: EditorialResumen) {
  return {
    id: e.id,
    slug: e.slug,
    nombre: e.name,
    logo_url: e.logoUrl,
    descripcion: e.description,
    propia: e.isOwnBrand,
    juegos_activos: e.activeGames,
  };
}

/** CU-08 (v2) · Explorar Editoriales Aliadas. Público (anónimo o logueado) y de solo lectura. */
@Controller('editoriales')
export class EditorialesController {
  constructor(
    private readonly listarEditoriales: ListarEditoriales,
    private readonly verEditorial: VerEditorial,
  ) {}

  @Get()
  async listar(@Query(new ZodValidationPipe(listadoEditorialesQuerySchema)) query: ListadoEditorialesQuery) {
    const editoriales = await this.listarEditoriales.ejecutar({ q: query.q, niveles: query.nivel });
    return { datos: editoriales.map(aDto) };
  }

  /** A3: slug inexistente, mal formado o de una editorial inactiva → 404 sin detalles internos. */
  @Get(':slug')
  async detalle(@Param('slug') slug: string) {
    try {
      if (!SLUG_SEGURO.test(slug) || slug.length > 160) throw new EditorialNoEncontrada();
      return aDto(await this.verEditorial.ejecutar(slug));
    } catch (error) {
      if (error instanceof EditorialNoEncontrada) {
        throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
      }
      throw error;
    }
  }
}
