import { Body, Controller, Get, HttpCode, HttpException, Param, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { CancelarAltaPendiente, SolicitarCancelacion, VerCancelacion } from '../../application/cancelacion';
import {
  AltaPendienteNoSeCancelaConActa,
  BajaEnCurso,
  CancelacionInvalida,
  NoEsAltaPendiente,
  PlantelNoVisible,
  PrestamosAbiertosImpidenBaja,
  SinSuscripcionParaCancelar,
  SoloEncargadoCancela,
  SuscripcionFinalizada,
} from '../../domain/errores';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PROBLEMA_BAJA_EN_CURSO = 'urn:acalud:problema:baja-en-curso';
export const PROBLEMA_PRESTAMOS_ABIERTOS = 'urn:acalud:problema:prestamos-abiertos';
export const PROBLEMA_ALTA_PENDIENTE = 'urn:acalud:problema:alta-pendiente';
export const PROBLEMA_CANCELACION_INVALIDA = 'urn:acalud:problema:cancelacion-invalida';

/** Forma del pedido; las reglas (motivo, fecha no pasada, casilla) las valida el dominio (A5). */
const cancelacionSchema = z.object({
  motivo: z.string().max(40),
  detalle: z.string().max(2000, 'El detalle admite hasta 2.000 caracteres.').default(''),
  fecha: z.string().max(10),
  horario: z.string().max(120, 'El horario admite hasta 120 caracteres.'),
  contacto: z.string().max(200, 'El contacto admite hasta 200 caracteres.'),
  confirmacion: z.boolean(),
});

function mapearError(error: unknown): never {
  if (error instanceof SoloEncargadoCancela) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403); // A1
  if (error instanceof PlantelNoVisible) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof SinSuscripcionParaCancelar) throw new HttpException({ title: 'Sin suscripción', detail: error.message }, 404);
  if (error instanceof BajaEnCurso) throw new HttpException({ type: PROBLEMA_BAJA_EN_CURSO, title: 'Baja en curso', detail: error.message }, 409); // A2
  if (error instanceof SuscripcionFinalizada) throw new HttpException({ title: 'Suscripción finalizada', detail: error.message }, 409); // A2
  if (error instanceof AltaPendienteNoSeCancelaConActa) throw new HttpException({ type: PROBLEMA_ALTA_PENDIENTE, title: 'Alta pendiente', detail: error.message }, 409); // A2
  if (error instanceof NoEsAltaPendiente) throw new HttpException({ title: 'Sin alta pendiente', detail: error.message }, 409);
  if (error instanceof PrestamosAbiertosImpidenBaja) throw new HttpException({ type: PROBLEMA_PRESTAMOS_ABIERTOS, title: 'Préstamos pendientes', detail: error.message }, 409); // A3
  if (error instanceof CancelacionInvalida) {
    throw new HttpException({ type: PROBLEMA_CANCELACION_INVALIDA, title: 'Solicitud inválida', detail: error.message, errores: error.errores }, 422); // A5
  }
  throw error;
}

/** CU-20 (v2) · Solicitar Cancelación de Suscripción (Encargado). */
@Controller('instituciones')
@UseGuards(AuthGuard)
export class CancelacionController {
  constructor(
    private readonly vista: VerCancelacion,
    private readonly solicitar: SolicitarCancelacion,
    private readonly cancelarAlta: CancelarAltaPendiente,
  ) {}

  /** Pasos 1–4 (A1–A3): inventario a restituir, préstamos pendientes, baja vigente y motivos. */
  @Get(':institucion_id/suscripcion/cancelacion')
  async ver(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const v = await this.vista.ejecutar({ institucionId, usuarioId: req.autenticado.id });
      return {
        suscripcion: v.suscripcion && {
          id: v.suscripcion.id,
          estado: v.suscripcion.estado,
          ciclo: v.suscripcion.ciclo,
          proximo_vencimiento: v.suscripcion.proximoVencimiento,
          numero_presupuesto: v.suscripcion.numeroPresupuesto,
        },
        ejemplares: v.ejemplares,
        prestamos_abiertos: v.prestamosAbiertos,
        retiro: v.retiro,
        motivos: v.motivos,
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Pasos 5–11 (A1–A7): "Confirmar Solicitud de Cancelación". */
  @Post(':institucion_id/suscripcion/cancelacion')
  @HttpCode(201)
  async confirmar(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string, @Body(new ZodValidationPipe(cancelacionSchema)) b: z.infer<typeof cancelacionSchema>) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      return await this.solicitar.ejecutar({ institucionId, usuarioId: req.autenticado.id, ...b });
    } catch (e) {
      mapearError(e);
    }
  }

  /** A2 (pending_payment): cancelar el alta pendiente de pago, sin acta de recupero. */
  @Post(':institucion_id/suscripcion/cancelacion-alta')
  @HttpCode(204)
  async cancelarAltaPendiente(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string): Promise<void> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      await this.cancelarAlta.ejecutar({ institucionId, usuarioId: req.autenticado.id });
    } catch (e) {
      mapearError(e);
    }
  }
}
