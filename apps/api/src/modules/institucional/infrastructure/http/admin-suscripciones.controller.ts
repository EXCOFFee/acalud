import { Body, Controller, Get, HttpCode, HttpException, Param, ParseUUIDPipe, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import {
  ActivarSuscripcion,
  AprobarPagoRenovacion,
  PasarSuscripcionAMora,
  RechazarPagoSuscripcion,
  VerComprobanteAdmin,
  VerFichaSuscripcion,
  VerSuscripcionesAdmin,
} from '../../application/admin-suscripciones';
import {
  EjemplaresNoDisponibles,
  FlotaInsuficienteParaActivar,
  PagoInicialSeApruebaAlActivar,
  PagoNoRevisable,
  PagoSinComprobante,
  SeleccionNoCoincide,
  SinPagoInicialVigente,
  SuscripcionNoActivable,
  SuscripcionNoEncontrada,
  SuscripcionNoPasaAMora,
} from '../../domain/errores';

export const PROBLEMA_EJEMPLARES_NO_DISPONIBLES = 'urn:acalud:problema:ejemplares-no-disponibles';
export const PROBLEMA_FLOTA_INSUFICIENTE_ACTIVACION = 'urn:acalud:problema:flota-insuficiente-activacion';

const ESTADOS = ['pending_payment', 'active', 'past_due', 'cancellation_requested', 'retrieving', 'closed', 'cancelled'] as const;

const listaSchema = z.object({
  estado: z.enum(ESTADOS).optional(),
  institucion: z.string().trim().min(1).max(100).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(100).default(20),
});

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Pasos 6–7: ejemplares elegidos (sin repetir) y fecha de inicio (por defecto hoy). */
const activacionSchema = z.object({
  ejemplares: z
    .array(z.string().uuid())
    .min(1, 'Seleccioná los ejemplares a asignar.')
    .max(2000)
    .refine((l) => new Set(l).size === l.length, 'Un ejemplar no puede elegirse dos veces.'),
  inicio: z.string().regex(FECHA_RE, 'Fecha de inicio inválida (AAAA-MM-DD).').nullish(),
});
const motivoSchema = z.object({
  motivo: z.string({ message: 'Ingresá el motivo.' }).trim().min(1, 'Ingresá el motivo.').max(2000),
});

export function mapearErrorSuscripciones(error: unknown): never {
  if (error instanceof EjemplaresNoDisponibles) {
    throw new HttpException({ type: PROBLEMA_EJEMPLARES_NO_DISPONIBLES, title: 'Ejemplares no disponibles', detail: error.message }, 409); // A7
  }
  if (error instanceof FlotaInsuficienteParaActivar) {
    throw new HttpException({ type: PROBLEMA_FLOTA_INSUFICIENTE_ACTIVACION, title: 'Flota insuficiente', detail: error.message }, 409); // A2
  }
  if (
    error instanceof SuscripcionNoActivable ||
    error instanceof SinPagoInicialVigente ||
    error instanceof PagoNoRevisable ||
    error instanceof PagoInicialSeApruebaAlActivar ||
    error instanceof SuscripcionNoPasaAMora
  ) {
    throw new HttpException({ title: 'Conflicto', detail: error.message }, 409);
  }
  if (error instanceof SeleccionNoCoincide) throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422); // RN-34.2
  if (error instanceof SuscripcionNoEncontrada || error instanceof PagoSinComprobante) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  throw error;
}

/** CU-34 (v2) · Gestión de Suscripciones, Tickets y Recupero B2B (Backoffice, solo admin: paso 2 / A1). */
@Controller('admin/suscripciones')
@UseGuards(AuthGuard, AdminGuard)
export class AdminSuscripcionesController {
  constructor(
    private readonly lista: VerSuscripcionesAdmin,
    private readonly ficha: VerFichaSuscripcion,
    private readonly comprobante: VerComprobanteAdmin,
    private readonly activar: ActivarSuscripcion,
    private readonly rechazarPago: RechazarPagoSuscripcion,
    private readonly aprobarRenovacion: AprobarPagoRenovacion,
    private readonly mora: PasarSuscripcionAMora,
  ) {}

  @Get()
  async listar(@Query(new ZodValidationPipe(listaSchema)) q: z.infer<typeof listaSchema>) {
    const { filas, total } = await this.lista.ejecutar({
      estado: q.estado ?? null,
      institucion: q.institucion ?? null,
      pagina: q.pagina,
      tamanio: q.tamanio,
    });
    return {
      datos: filas.map((f) => ({
        id: f.id,
        numero_presupuesto: f.numeroPresupuesto,
        institucion: f.institucion,
        estado: f.estado,
        ciclo: f.ciclo,
        precio: f.precio,
        inicio: f.inicio,
        proximo_vencimiento: f.proximoVencimiento,
        pagos_por_revisar: f.pagosPorRevisar,
        alerta: f.alerta,
      })),
      paginacion: { pagina: q.pagina, tamanio: q.tamanio, total },
    };
  }

  @Get(':id')
  async verFicha(@Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    try {
      const f = await this.ficha.ejecutar(id);
      return {
        id: f.id,
        numero_presupuesto: f.numeroPresupuesto,
        estado: f.estado,
        ciclo: f.ciclo,
        precio: f.precio,
        inicio: f.inicio,
        proximo_vencimiento: f.proximoVencimiento,
        jornadas_incluidas: f.jornadasIncluidas,
        institucion: {
          id: f.institucion.id,
          razon_social: f.institucion.razonSocial,
          cuit: f.institucion.cuit,
          entidad_facturacion: f.institucion.entidadFacturacion,
        },
        pagos: f.pagos.map((p) => ({
          id: p.id,
          periodo_inicio: p.periodoInicio,
          periodo_fin: p.periodoFin,
          importe: p.importe,
          metodo: p.metodo,
          estado: p.estado,
          motivo_rechazo: p.motivoRechazo,
          acreditado_en: p.acreditadoEn?.toISOString() ?? null,
          tiene_comprobante: p.tieneComprobante,
        })),
        items: f.items.map((i) => ({
          producto_id: i.productoId,
          titulo: i.titulo,
          sku: i.sku,
          cantidad: i.cantidad,
          disponibles: i.disponibles.map((d) => ({ id: d.id, codigo: d.codigo, adquirida_en: d.adquiridaEn })),
        })),
        asignados: f.asignados,
      };
    } catch (e) {
      mapearErrorSuscripciones(e);
    }
  }

  @Get(':id/pagos/:pago_id/comprobante')
  async verComprobante(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Param('pago_id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) pagoId: string,
  ) {
    try {
      const r = await this.comprobante.ejecutar(id, pagoId);
      return { url: r.url, expira_en_segundos: r.expiraEnSegundos };
    } catch (e) {
      mapearErrorSuscripciones(e);
    }
  }

  /** Pasos 6–11 (A2, A7): "Aprobar Pago y Activar Suscripción". */
  @Post(':id/activacion')
  @HttpCode(200)
  async activarSuscripcion(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body(new ZodValidationPipe(activacionSchema)) b: z.infer<typeof activacionSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      const r = await this.activar.ejecutar({ suscripcionId: id, adminId: req.autenticado.id, ejemplares: b.ejemplares, inicio: b.inicio ?? null });
      return {
        numero_presupuesto: r.numeroPresupuesto,
        institucion: r.institucion,
        ejemplares: r.ejemplares,
        codigos: r.codigos,
        proximo_vencimiento: r.proximoVencimiento,
      };
    } catch (e) {
      mapearErrorSuscripciones(e);
    }
  }

  /** A2 (pago inicial) / A6 (renovación): "Rechazar Comprobante" con motivo obligatorio. */
  @Post(':id/pagos/:pago_id/rechazo')
  @HttpCode(204)
  async rechazarComprobante(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Param('pago_id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) pagoId: string,
    @Body(new ZodValidationPipe(motivoSchema)) b: z.infer<typeof motivoSchema>,
  ): Promise<void> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      await this.rechazarPago.ejecutar({ suscripcionId: id, pagoId, adminId: req.autenticado.id, motivo: b.motivo });
    } catch (e) {
      mapearErrorSuscripciones(e);
    }
  }

  /** A6: validar el comprobante de una renovación (extiende el vencimiento; sale de mora). */
  @Post(':id/pagos/:pago_id/aprobacion')
  @HttpCode(200)
  async aprobarPagoRenovacion(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Param('pago_id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) pagoId: string,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      const r = await this.aprobarRenovacion.ejecutar({ suscripcionId: id, pagoId, adminId: req.autenticado.id });
      return { proximo_vencimiento: r.proximoVencimiento, reactivada: r.reactivada };
    } catch (e) {
      mapearErrorSuscripciones(e);
    }
  }

  /** A6: pasar a mora (past_due) vencido el período de gracia. */
  @Post(':id/mora')
  @HttpCode(204)
  async pasarAMora(@Req() req: RequestAutenticada, @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string): Promise<void> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      await this.mora.ejecutar({ suscripcionId: id, adminId: req.autenticado.id });
    } catch (e) {
      mapearErrorSuscripciones(e);
    }
  }
}
