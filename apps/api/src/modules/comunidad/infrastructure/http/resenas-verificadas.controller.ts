import { Body, Controller, Get, HttpCode, HttpException, Param, Post, Put, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { EditarMiResena, PublicarResenaVerificada, VerFormularioResena } from '../../application/publicar-resena';
import { DatosResenaInvalidos, JuegoNoDisponible, ResenaDuplicada, ResenaModerada, ResenaNoElegible, ResenaNoEncontrada } from '../../domain/errores';

export const PROBLEMA_RESENA_NO_ELEGIBLE = 'urn:acalud:problema:resena-no-elegible';
export const PROBLEMA_RESENA_MODERADA = 'urn:acalud:problema:resena-moderada';
export const PROBLEMA_RESENA_DUPLICADA = 'urn:acalud:problema:resena-duplicada';
export const PROBLEMA_RESENA_INVALIDA = 'urn:acalud:problema:resena-invalida';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Los campos se validan en el dominio (A5) para devolver un error por campo con el texto del CU.
// zod 4: `z.unknown()` exige que la clave exista; `.optional()` deja que falte y decida el dominio.
const camposSchema = {
  calificacion: z.unknown().optional(),
  nivel_id: z.unknown().optional(),
  comentario: z.unknown().optional(),
};
const publicarSchema = z.object({
  ...camposSchema,
  respaldo: z
    .discriminatedUnion('tipo', [
      z.object({ tipo: z.literal('b2c_order') }),
      z.object({ tipo: z.literal('b2b_ludoteca'), institucion_id: z.string().uuid('Elegí una institución válida.') }),
    ])
    .optional(),
});
const editarSchema = z.object(camposSchema);

function mapearError(error: unknown): never {
  if (error instanceof JuegoNoDisponible || error instanceof ResenaNoEncontrada) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  if (error instanceof ResenaNoElegible) throw new HttpException({ type: PROBLEMA_RESENA_NO_ELEGIBLE, title: 'Reseña no habilitada', detail: error.message }, 403);
  if (error instanceof ResenaModerada) throw new HttpException({ type: PROBLEMA_RESENA_MODERADA, title: 'Reseña moderada', detail: error.message }, 409);
  if (error instanceof ResenaDuplicada) throw new HttpException({ type: PROBLEMA_RESENA_DUPLICADA, title: 'Reseña ya guardada', detail: error.message }, 409);
  if (error instanceof DatosResenaInvalidos) {
    throw new HttpException({ type: PROBLEMA_RESENA_INVALIDA, title: 'Revisá la reseña', detail: error.message, errores: error.errores }, 422);
  }
  throw error;
}

/** CU-15 (v2) · Publicar y editar la reseña pedagógica verificada. Elegibilidad siempre en el servidor (RNF-02). */
@Controller('catalogo/juegos/:juego_id')
@UseGuards(AuthGuard)
export class ResenasVerificadasController {
  constructor(
    private readonly formulario: VerFormularioResena,
    private readonly publicar: PublicarResenaVerificada,
    private readonly editar: EditarMiResena,
  ) {}

  /** Pasos 3–4, A2, A3, A4: qué puede hacer el usuario con este juego y con qué respaldo. */
  @Get('mi-resena')
  async verFormulario(@Param('juego_id') juegoId: string, @Req() req: RequestAutenticada) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      if (!UUID_RE.test(juegoId)) throw new JuegoNoDisponible();
      return await this.formulario.ejecutar(req.autenticado.id, juegoId);
    } catch (error) {
      mapearError(error);
    }
  }

  @Post('resenas')
  @HttpCode(201)
  async publicarResena(
    @Param('juego_id') juegoId: string,
    @Body(new ZodValidationPipe(publicarSchema)) body: z.infer<typeof publicarSchema>,
    @Req() req: RequestAutenticada,
  ): Promise<{ id: string; numero: number; mensaje: string }> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      if (!UUID_RE.test(juegoId)) throw new JuegoNoDisponible();
      return await this.publicar.ejecutar({
        usuarioId: req.autenticado.id,
        productoId: juegoId,
        calificacion: body.calificacion,
        nivel_id: body.nivel_id,
        comentario: body.comentario,
        respaldo: body.respaldo,
      });
    } catch (error) {
      mapearError(error);
    }
  }

  /** A3: editar la reseña propia (calificación, nivel y experiencia). */
  @Put('mi-resena')
  async editarResena(
    @Param('juego_id') juegoId: string,
    @Body(new ZodValidationPipe(editarSchema)) body: z.infer<typeof editarSchema>,
    @Req() req: RequestAutenticada,
  ): Promise<{ mensaje: string; aval_retirado: boolean }> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      if (!UUID_RE.test(juegoId)) throw new JuegoNoDisponible();
      return await this.editar.ejecutar({ usuarioId: req.autenticado.id, productoId: juegoId, calificacion: body.calificacion, nivel_id: body.nivel_id, comentario: body.comentario });
    } catch (error) {
      mapearError(error);
    }
  }
}
