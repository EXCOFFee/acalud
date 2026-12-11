import { Body, Controller, Get, HttpCode, HttpException, Param, ParseUUIDPipe, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { CambiarAvalResena, OcultarResena, PublicarResena, VerBandejaResenas, VerResenaAdmin } from '../../application/moderar-resenas';
import { AvalNoElegible, ModeracionNoAplicable, MotivoModeracionInvalido, ResenaNoEncontrada } from '../../domain/errores';
import { ATAJOS_MOTIVO } from '../../domain/moderacion-resena';

export const PROBLEMA_AVAL_NO_ELEGIBLE = 'urn:acalud:problema:aval-no-elegible';
export const PROBLEMA_MODERACION_NO_APLICABLE = 'urn:acalud:problema:moderacion-no-aplicable';
export const PROBLEMA_MOTIVO_MODERACION = 'urn:acalud:problema:motivo-moderacion-invalido';

const bandejaSchema = z.object({
  estado: z.enum(['flagged', 'published', 'hidden']).optional(),
  fuente: z.enum(['b2c_order', 'b2b_ludoteca']).optional(),
  producto: z.string().trim().min(1).max(120).optional(),
  editorial_id: z.string().uuid().optional(),
  aval: z.enum(['true', 'false']).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(100).default(20),
});
const publicarSchema = z.object({ nota: z.string().max(500, 'La nota admite hasta 500 caracteres.').optional() });
const ocultarSchema = z.object({ motivo: z.string().max(2000) });
const avalSchema = z.object({ otorgar: z.boolean() });

function mapearError(error: unknown): never {
  if (error instanceof ResenaNoEncontrada) throw new HttpException({ title: 'No encontrada', detail: error.message }, 404);
  if (error instanceof AvalNoElegible) throw new HttpException({ type: PROBLEMA_AVAL_NO_ELEGIBLE, title: 'Aval no elegible', detail: error.message }, 409); // A5
  if (error instanceof ModeracionNoAplicable) throw new HttpException({ type: PROBLEMA_MODERACION_NO_APLICABLE, title: 'Moderación no aplicable', detail: error.message }, 409); // A7
  if (error instanceof MotivoModeracionInvalido) {
    throw new HttpException({ type: PROBLEMA_MOTIVO_MODERACION, title: 'Motivo inválido', detail: error.message, errores: [{ campo: 'motivo', mensaje: error.message }] }, 422); // A6
  }
  throw error;
}

function actor(req: RequestAutenticada): string {
  if (req.autenticado === undefined) throw new UnauthorizedException();
  return req.autenticado.id;
}

/** CU-35 (v2) · Moderar Reseñas Pedagógicas (Backoffice). */
@Controller('admin/resenas')
@UseGuards(AuthGuard, AdminGuard)
export class AdminResenasController {
  constructor(
    private readonly bandeja: VerBandejaResenas,
    private readonly ficha: VerResenaAdmin,
    private readonly publicar: PublicarResena,
    private readonly ocultar: OcultarResena,
    private readonly aval: CambiarAvalResena,
  ) {}

  /** Paso 3 / A2: contadores, filtros combinables y grilla (reportadas primero). */
  @Get()
  async verBandeja(@Query(new ZodValidationPipe(bandejaSchema)) q: z.infer<typeof bandejaSchema>) {
    const r = await this.bandeja.ejecutar({
      estado: q.estado,
      fuente: q.fuente,
      producto: q.producto,
      editorialId: q.editorial_id,
      aval: q.aval === undefined ? undefined : q.aval === 'true',
      pagina: q.pagina,
      tamanio: q.tamanio,
    });
    return {
      contadores: {
        reportadas: r.contadores.reportadas,
        publicadas: r.contadores.publicadas,
        ocultas: r.contadores.ocultas,
        con_aval: r.contadores.conAval,
        revision_menores: r.contadores.revisionMenores,
      },
      datos: r.datos.map((x) => ({
        id: x.id,
        numero: x.numero,
        fecha: x.fecha.toISOString(),
        juego: x.juego,
        editorial: x.editorial,
        autor: x.autor,
        fuente: x.fuente,
        nivel: x.nivel,
        calificacion: x.calificacion,
        extracto: x.extracto,
        estado: x.estado,
        aval: x.aval,
        revision_pendiente: x.revisionPendiente,
      })),
      paginacion: { pagina: q.pagina, tamanio: q.tamanio, total: r.total },
      atajos_motivo: ATAJOS_MOTIVO,
    };
  }

  /** Paso 5: ficha completa de moderación. */
  @Get(':id')
  async verFicha(@Param('id', ParseUUIDPipe) id: string) {
    try {
      const d = await this.ficha.ejecutar(id);
      return {
        id: d.id,
        numero: d.numero,
        creada: d.creada.toISOString(),
        editada: d.editada.toISOString(),
        juego: d.juego,
        editorial: d.editorial,
        calificacion: d.calificacion,
        nivel: d.nivel,
        comentario: d.comentario,
        autor: d.autor,
        fuente: d.fuente,
        orden: d.orden,
        institucion: d.institucion && { id: d.institucion.id, nombre: d.institucion.nombre, estado_suscripcion: d.institucion.estadoSuscripcion },
        estado: d.estado,
        aval: d.aval,
        revision_pendiente: d.revisionPendiente,
        historial: d.historial.map((h) => ({ accion: h.accion, fecha: h.fecha.toISOString(), actor: h.actor, datos: h.datos })),
        acciones: d.acciones,
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** A3: aprobar una reportada o restituir una oculta. */
  @Post(':id/publicacion')
  @HttpCode(200)
  async publicarResena(@Req() req: RequestAutenticada, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(publicarSchema)) b: z.infer<typeof publicarSchema>) {
    try {
      const r = await this.publicar.ejecutar({ id, actorId: actor(req), nota: b.nota });
      return { numero: r.numero, estado: 'published' };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Pasos 6–10 / A6: ocultar con motivo. */
  @Post(':id/ocultamiento')
  @HttpCode(200)
  async ocultarResena(@Req() req: RequestAutenticada, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(ocultarSchema)) b: z.infer<typeof ocultarSchema>) {
    try {
      const r = await this.ocultar.ejecutar({ id, actorId: actor(req), motivo: b.motivo });
      return { numero: r.numero, estado: 'hidden' };
    } catch (e) {
      mapearError(e);
    }
  }

  /** A4 / A5: otorgar o revocar el aval institucional. */
  @Post(':id/aval')
  @HttpCode(200)
  async cambiarAval(@Req() req: RequestAutenticada, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(avalSchema)) b: z.infer<typeof avalSchema>) {
    try {
      const r = await this.aval.ejecutar({ id, actorId: actor(req), otorgar: b.otorgar });
      return { numero: r.numero, aval: r.aval };
    } catch (e) {
      mapearError(e);
    }
  }
}
