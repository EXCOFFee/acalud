import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { InformarPagoSuscripcion, VerComprobantePago, VerEscuelasEncargadas, VerLudoteca } from '../../application/suscripcion';
import {
  ComprobanteInvalido,
  ComprobanteNoAlmacenado,
  ComprobanteYaInformado,
  PagoNoReemplazable,
  PagoSinComprobante,
  PlantelNoVisible,
  SoloEncargadoVeSuscripcion,
  SuscripcionNoAdmitePagos,
} from '../../domain/errores';

export const PROBLEMA_COMPROBANTE_YA_INFORMADO = 'urn:acalud:problema:comprobante-ya-informado';

/** Campos de texto del multipart (CU-37 pasos 5–6, A5). */
const pagoSchema = z.object({
  metodo: z.enum(['transfer', 'purchase_order'], { message: 'Elegí el medio de pago.' }),
  reemplaza_pago_id: z.string().uuid().optional(),
});
type PagoBody = z.infer<typeof pagoSchema>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapearError(error: unknown): never {
  if (error instanceof PlantelNoVisible || error instanceof PagoSinComprobante) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  if (error instanceof ComprobanteYaInformado) {
    throw new HttpException({ type: PROBLEMA_COMPROBANTE_YA_INFORMADO, title: 'Comprobante ya informado', detail: error.message }, 409); // A4
  }
  if (error instanceof SuscripcionNoAdmitePagos || error instanceof PagoNoReemplazable) {
    throw new HttpException({ title: 'Conflicto', detail: error.message }, 409); // A6 / A5
  }
  if (error instanceof ComprobanteInvalido) throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422); // A3
  if (error instanceof ComprobanteNoAlmacenado) throw new HttpException({ title: 'Servicio no disponible', detail: error.message }, 503); // A8
  if (error instanceof SoloEncargadoVeSuscripcion) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403); // A1
  throw error;
}

/** CU-37 (v2) · Ver Cotizaciones, Suscripción y Pagos B2B (Encargado Institucional). */
@Controller('instituciones')
@UseGuards(AuthGuard)
export class SuscripcionController {
  constructor(
    private readonly escuelas: VerEscuelasEncargadas,
    private readonly ludoteca: VerLudoteca,
    private readonly comprobante: VerComprobantePago,
    private readonly informarPago: InformarPagoSuscripcion,
  ) {}

  /** A7: escuelas donde soy Encargado activo (selector de establecimiento). */
  @Get('mine/encargado')
  async misEscuelas(@Req() req: RequestAutenticada) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    return { escuelas: await this.escuelas.ejecutar(req.autenticado.id) };
  }

  /** Pasos 1–3: suscripción, cotizaciones y pagos de la institución. */
  @Get(':institucion_id/ludoteca')
  async ver(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const v = await this.ludoteca.ejecutar({ institucionId, usuarioId: req.autenticado.id });
      const s = v.suscripcion;
      return {
        suscripcion: s && {
          id: s.id,
          estado: s.estado,
          ciclo: s.ciclo,
          precio: s.precio,
          inicio: s.inicio,
          proximo_vencimiento: s.proximoVencimiento,
          numero_presupuesto: s.numeroPresupuesto,
        },
        puede_informar_renovacion: v.puedeInformarRenovacion,
        cotizaciones: v.cotizaciones.map((c) => ({
          id: c.id,
          numero: c.numero,
          solicitada_en: c.solicitadaEn.toISOString(),
          ciclo: c.ciclo,
          estado: c.estado,
          valida_hasta: c.validaHasta,
          precio: c.precio,
          tiene_pdf: c.tienePdf,
        })),
        pagos: v.pagos.map((p) => ({
          id: p.id,
          periodo_inicio: p.periodoInicio,
          periodo_fin: p.periodoFin,
          importe: p.importe,
          metodo: p.metodo,
          estado: p.estado,
          motivo_rechazo: p.motivoRechazo,
          acreditado_en: p.acreditadoEn?.toISOString() ?? null,
          tiene_comprobante: p.tieneComprobante,
          reemplazable: p.reemplazable,
        })),
        transferencia: v.transferencia,
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Paso 3, visor seguro del comprobante (RNF-02): enlace firmado de 5 minutos. */
  @Get(':institucion_id/suscripcion/pagos/:pago_id/comprobante')
  async verComprobante(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Param('pago_id') pagoId: string,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(pagoId)) mapearError(new PlantelNoVisible());
    try {
      const r = await this.comprobante.ejecutar({ institucionId, pagoId, usuarioId: req.autenticado.id });
      return { url: r.url, expira_en_segundos: r.expiraEnSegundos };
    } catch (e) {
      mapearError(e);
    }
  }

  /**
   * Pasos 4–10 (A3–A6, A8): informar el comprobante de renovación, o reemplazar uno rechazado
   * (`reemplaza_pago_id`). multipart/form-data con el archivo `comprobante`.
   */
  @Post(':institucion_id/suscripcion/pagos')
  @HttpCode(201)
  @UseInterceptors(FileInterceptor('comprobante', { limits: { fileSize: 6 * 1024 * 1024, files: 1 } }))
  async informar(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Body(new ZodValidationPipe(pagoSchema)) body: PagoBody,
    @UploadedFile() archivo: { buffer: Buffer } | undefined,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const r = await this.informarPago.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        metodo: body.metodo,
        comprobante: archivo?.buffer ?? null,
        reemplazaPagoId: body.reemplaza_pago_id ?? null,
      });
      return { pago_id: r.pagoId, periodo_inicio: r.periodoInicio, periodo_fin: r.periodoFin };
    } catch (e) {
      mapearError(e);
    }
  }
}
