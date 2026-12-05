import { Body, Controller, Get, HttpCode, HttpException, Param, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import { OpcionalAuthGuard } from '../../../../platform/auth/opcional-auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { ReportarResena, VerResenasDeJuego } from '../../application/resenas-publicas';
import { JuegoNoDisponible, MotivoReporteInvalido, ReporteDuplicado, ResenaNoEncontrada } from '../../domain/errores';
import { DETALLE_MAX, MENSAJE_REPORTE_OK, MOTIVOS_REPORTE, type MotivoReporte } from '../../domain/resena-publica';

export const PROBLEMA_REPORTE_DUPLICADO = 'urn:acalud:problema:resena-ya-reportada';
export const PROBLEMA_MOTIVO_REPORTE = 'urn:acalud:problema:motivo-reporte-invalido';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MOTIVOS = Object.keys(MOTIVOS_REPORTE) as [MotivoReporte, ...MotivoReporte[]];

const paginaSchema = z.object({
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(20).default(5),
});
const reporteSchema = z.object({
  motivo: z.enum(MOTIVOS, { errorMap: () => ({ message: 'Elegí un motivo de la lista.' }) }),
  detalle: z.string().max(DETALLE_MAX, `El detalle admite hasta ${DETALLE_MAX} caracteres.`).optional(),
});

/** CU-07 (v2) · Reseñas en la ficha pública (paso 7) y reporte (A5). */
@Controller()
export class ResenasPublicasController {
  constructor(
    private readonly ver: VerResenasDeJuego,
    private readonly reportar: ReportarResena,
  ) {}

  @Get('catalogo/juegos/:juego_id/resenas')
  @UseGuards(OpcionalAuthGuard)
  async listar(
    @Param('juego_id') juegoId: string,
    @Query(new ZodValidationPipe(paginaSchema)) q: z.infer<typeof paginaSchema>,
    @Req() req: RequestAutenticada,
  ) {
    try {
      if (!UUID_RE.test(juegoId)) throw new JuegoNoDisponible();
      return await this.ver.ejecutar({ productoId: juegoId, pagina: q.pagina, tamanio: q.tamanio, usuarioId: req.autenticado?.id ?? null });
    } catch (error) {
      if (error instanceof JuegoNoDisponible) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
      throw error;
    }
  }

  @Post('resenas/:resena_id/reportes')
  @HttpCode(201)
  @UseGuards(AuthGuard)
  async reportarResena(
    @Param('resena_id') resenaId: string,
    @Body(new ZodValidationPipe(reporteSchema)) body: z.infer<typeof reporteSchema>,
    @Req() req: RequestAutenticada,
  ): Promise<{ mensaje: string }> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      if (!UUID_RE.test(resenaId)) throw new ResenaNoEncontrada();
      await this.reportar.ejecutar({ resenaId, usuarioId: req.autenticado.id, motivo: body.motivo, detalle: body.detalle });
      return { mensaje: MENSAJE_REPORTE_OK };
    } catch (error) {
      if (error instanceof ResenaNoEncontrada) throw new HttpException({ title: 'No encontrada', detail: error.message }, 404);
      if (error instanceof ReporteDuplicado) {
        throw new HttpException({ type: PROBLEMA_REPORTE_DUPLICADO, title: 'Reseña ya reportada', detail: error.message }, 409);
      }
      if (error instanceof MotivoReporteInvalido) {
        throw new HttpException(
          { type: PROBLEMA_MOTIVO_REPORTE, title: 'Motivo inválido', detail: error.message, errores: [{ campo: 'detalle', mensaje: error.message }] },
          422,
        );
      }
      throw error;
    }
  }
}
