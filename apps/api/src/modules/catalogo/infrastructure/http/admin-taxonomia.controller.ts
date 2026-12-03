import { Body, Controller, Delete, Get, HttpCode, HttpException, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { EliminarTerminoTaxonomia, GuardarTerminoTaxonomia, VerTaxonomia } from '../../application/taxonomia-admin';
import { NombreTaxonomiaDuplicado, TerminoTaxonomiaEnUso, TerminoTaxonomiaNoEncontrado } from '../../domain/errores';
import type { TerminoTaxonomia, TipoTaxonomia } from '../../domain/ports/taxonomia-admin.repository';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Segmento de URL → tipo de término. Cualquier otro segmento es 404. */
const TIPOS: Record<string, TipoTaxonomia> = { materias: 'materia', habilidades: 'habilidad' };

const terminoSchema = z.object({
  nombre: z.string().trim().min(1).max(100),
  descripcion: z.string().trim().max(1000).nullish(), // solo habilidades blandas
});
type TerminoBody = z.infer<typeof terminoSchema>;

function aDto(t: TerminoTaxonomia, tipo: TipoTaxonomia) {
  return {
    id: t.id,
    nombre: t.nombre,
    ...(tipo === 'habilidad' ? { descripcion: t.descripcion } : {}),
    juegos_que_la_usan: t.juegos.length,
    perfiles_que_la_usan: t.perfiles,
  };
}

function tipoDe(segmento: string): TipoTaxonomia {
  const tipo = TIPOS[segmento];
  if (!tipo) throw new HttpException({ title: 'No encontrado', detail: 'Recurso inexistente' }, 404);
  return tipo;
}

function mapearError(error: unknown): never {
  if (error instanceof TerminoTaxonomiaNoEncontrado) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  if (error instanceof NombreTaxonomiaDuplicado || error instanceof TerminoTaxonomiaEnUso) {
    throw new HttpException({ title: 'Conflicto', detail: error.message }, 409);
  }
  throw error;
}

/** CU-30 (v2) A3 · Taxonomía Pedagógica (solo Administrador). */
@Controller('admin/taxonomia')
@UseGuards(AuthGuard, AdminGuard)
export class AdminTaxonomiaController {
  constructor(
    private readonly verTaxonomia: VerTaxonomia,
    private readonly guardarTermino: GuardarTerminoTaxonomia,
    private readonly eliminarTermino: EliminarTerminoTaxonomia,
  ) {}

  @Get()
  async ver() {
    const t = await this.verTaxonomia.ejecutar();
    return {
      niveles: t.niveles.map((n) => ({ id: n.id, nombre: n.nombre, habilitado_b2b: n.habilitadoB2b, orden: n.orden })),
      materias: t.materias.map((m) => aDto(m, 'materia')),
      habilidades: t.habilidades.map((h) => aDto(h, 'habilidad')),
    };
  }

  @Post(':tipo')
  async crear(
    @Req() req: RequestAutenticada,
    @Param('tipo') segmento: string,
    @Body(new ZodValidationPipe(terminoSchema)) body: TerminoBody,
  ) {
    const tipo = tipoDe(segmento);
    try {
      const t = await this.guardarTermino.ejecutar({
        tipo,
        nombre: body.nombre,
        descripcion: tipo === 'habilidad' ? (body.descripcion ?? null) : null,
        adminId: req.autenticado!.id,
      });
      return { termino: aDto(t, tipo) };
    } catch (e) {
      mapearError(e);
    }
  }

  @Put(':tipo/:id')
  async actualizar(
    @Req() req: RequestAutenticada,
    @Param('tipo') segmento: string,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(terminoSchema)) body: TerminoBody,
  ) {
    const tipo = tipoDe(segmento);
    try {
      if (!UUID_RE.test(id)) throw new TerminoTaxonomiaNoEncontrado();
      const t = await this.guardarTermino.ejecutar({
        tipo,
        id,
        nombre: body.nombre,
        descripcion: tipo === 'habilidad' ? (body.descripcion ?? null) : null,
        adminId: req.autenticado!.id,
      });
      return { termino: aDto(t, tipo) };
    } catch (e) {
      mapearError(e);
    }
  }

  @Delete(':tipo/:id')
  @HttpCode(204)
  async eliminar(@Req() req: RequestAutenticada, @Param('tipo') segmento: string, @Param('id') id: string) {
    const tipo = tipoDe(segmento);
    try {
      if (!UUID_RE.test(id)) throw new TerminoTaxonomiaNoEncontrado();
      await this.eliminarTermino.ejecutar({ tipo, id, adminId: req.autenticado!.id });
    } catch (e) {
      mapearError(e);
    }
  }
}
