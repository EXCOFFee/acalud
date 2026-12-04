import { Controller, Get, HttpException, Param, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { VerComprobantePago, VerEscuelasEncargadas, VerLudoteca } from '../../application/suscripcion';
import { PagoSinComprobante, PlantelNoVisible, SoloEncargadoVeSuscripcion } from '../../domain/errores';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapearError(error: unknown): never {
  if (error instanceof PlantelNoVisible || error instanceof PagoSinComprobante) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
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
}
