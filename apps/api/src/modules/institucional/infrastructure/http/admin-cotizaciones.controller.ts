import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  StreamableFile,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import {
  DescargarPresupuestoAdmin,
  DuplicarCotizacion,
  EmitirPresupuesto,
  PrevisualizarPresupuesto,
  RechazarSolicitudCotizacion,
  VerBandejaCotizaciones,
  VerCotizacionAdmin,
} from '../../application/presupuestos';
import {
  CotizacionNoEditable,
  CotizacionNoEncontrada,
  FlotaInsuficiente,
  JuegosNoDisponibles,
  PdfNoGenerado,
  PresupuestoSinPdf,
  SoloSolicitadasSeRechazan,
  SoloVencidasSeDuplican,
  VigenciaInvalida,
} from '../../domain/errores';
import type { CondicionesPresupuesto } from '../../domain/ports/presupuestos.repository';

export const PROBLEMA_FLOTA_INSUFICIENTE = 'urn:acalud:problema:flota-insuficiente';
export const PROBLEMA_COTIZACION_NO_EDITABLE = 'urn:acalud:problema:cotizacion-no-editable';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Query de la bandeja (CU-33 paso 3). */
const bandejaSchema = z.object({
  estado: z.enum(['requested', 'sent', 'approved', 'rejected', 'expired']).optional(),
  institucion: z.string().trim().min(1).max(100).optional(),
  desde: z.string().regex(FECHA_RE, 'Fecha inválida (AAAA-MM-DD).').optional(),
  hasta: z.string().regex(FECHA_RE, 'Fecha inválida (AAAA-MM-DD).').optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(100).default(20),
});
type BandejaQuery = z.infer<typeof bandejaSchema>;

/** Cuerpo de emitir / previsualizar (CU-33 pasos 5–8, A6). */
const presupuestoSchema = z.object({
  ciclo: z.enum(['monthly', 'annual'], { message: 'Elegí el ciclo de facturación (mensual o anual).' }),
  jornadas: z.number().int('Las jornadas deben ser un número entero.').min(0, 'Las jornadas no pueden ser negativas.').max(32767),
  precio: z
    .number({ message: 'Ingresá el importe acordado.' })
    .min(0, 'El importe no puede ser negativo.')
    .max(9_999_999_999.99) // numeric(12,2)
    // Tolerancia: 0.1 * 100 = 10.000000000000002 en coma flotante.
    .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'El importe admite como máximo dos decimales.'),
  valida_hasta: z.string().regex(FECHA_RE, 'Ingresá la fecha de validez (AAAA-MM-DD).'),
  notas: z.string().trim().max(2000).nullish(),
  items: z
    .array(
      z.object({
        producto_id: z.string().uuid(),
        cantidad: z.number().int().min(1, 'Cada juego debe tener una cantidad mayor a 0.').max(100000),
      }),
    )
    .min(1, 'Agregá al menos un juego al presupuesto.')
    .max(200)
    .refine((l) => new Set(l.map((i) => i.producto_id)).size === l.length, 'Un juego no puede repetirse en el presupuesto.'),
  confirmar_flota_insuficiente: z.boolean().default(false), // A2
});
type PresupuestoBody = z.infer<typeof presupuestoSchema>;

const condiciones = (b: PresupuestoBody): CondicionesPresupuesto => ({
  ciclo: b.ciclo,
  jornadas: b.jornadas,
  precio: b.precio,
  validaHasta: b.valida_hasta,
  notas: b.notas ? b.notas : null,
  items: b.items.map((i) => ({ productoId: i.producto_id, cantidad: i.cantidad })),
});

/** A4: motivo obligatorio. */
const rechazoSchema = z.object({
  motivo: z.string({ message: 'Ingresá el motivo del rechazo.' }).trim().min(1, 'Ingresá el motivo del rechazo.').max(2000),
});
type RechazoBody = z.infer<typeof rechazoSchema>;

function mapearError(error: unknown): never {
  if (error instanceof CotizacionNoEncontrada || error instanceof PresupuestoSinPdf) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  if (error instanceof SoloSolicitadasSeRechazan || error instanceof SoloVencidasSeDuplican) {
    throw new HttpException({ title: 'Conflicto', detail: error.message }, 409);
  }
  if (error instanceof CotizacionNoEditable) {
    throw new HttpException({ type: PROBLEMA_COTIZACION_NO_EDITABLE, title: 'Cotización cerrada', detail: error.message }, 409); // A5
  }
  if (error instanceof FlotaInsuficiente) {
    throw new HttpException({ type: PROBLEMA_FLOTA_INSUFICIENTE, title: 'Flota insuficiente', detail: error.message }, 409); // A2
  }
  if (error instanceof VigenciaInvalida || error instanceof JuegosNoDisponibles) {
    throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422); // A6
  }
  if (error instanceof PdfNoGenerado) throw new HttpException({ title: 'Servicio no disponible', detail: error.message }, 503); // A7
  throw error;
}

/** CU-33 (v2) · Cotizaciones y Presupuestos B2B del Backoffice (solo admin: paso 2 / A1). */
@Controller('admin/cotizaciones')
@UseGuards(AuthGuard, AdminGuard)
export class AdminCotizacionesController {
  constructor(
    private readonly verBandeja: VerBandejaCotizaciones,
    private readonly verCotizacion: VerCotizacionAdmin,
    private readonly previsualizar: PrevisualizarPresupuesto,
    private readonly emitir: EmitirPresupuesto,
    private readonly rechazar: RechazarSolicitudCotizacion,
    private readonly duplicar: DuplicarCotizacion,
    private readonly descargar: DescargarPresupuestoAdmin,
  ) {}

  @Get()
  async listar(@Query(new ZodValidationPipe(bandejaSchema)) q: BandejaQuery) {
    const { filas, total } = await this.verBandeja.ejecutar({
      estado: q.estado ?? null,
      institucion: q.institucion ?? null,
      desde: q.desde ?? null,
      hasta: q.hasta ?? null,
      pagina: q.pagina,
      tamanio: q.tamanio,
    });
    return {
      datos: filas.map((f) => ({
        id: f.id,
        numero: f.numero,
        institucion: f.institucion,
        estado: f.estado,
        solicitada_en: f.solicitadaEn.toISOString(),
        ciclo: f.ciclo,
        juegos: f.juegos,
        precio: f.precio,
        valida_hasta: f.validaHasta,
      })),
      paginacion: { pagina: q.pagina, tamanio: q.tamanio, total },
    };
  }

  @Get(':id')
  async detalle(@Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    try {
      const d = await this.verCotizacion.ejecutar(id);
      return {
        id: d.id,
        numero: d.numero,
        estado: d.estado,
        solicitada_en: d.solicitadaEn.toISOString(),
        institucion: {
          id: d.institucion.id,
          razon_social: d.institucion.razonSocial,
          cuit: d.institucion.cuit,
          tipo_gestion: d.institucion.tipoGestion,
          niveles: d.institucion.niveles,
          domicilio: d.institucion.domicilio,
          email: d.institucion.email,
          entidad_facturacion: d.institucion.entidadFacturacion,
        },
        encargado: d.encargado,
        paquete_base: d.paqueteBase && {
          id: d.paqueteBase.id,
          nombre: d.paqueteBase.nombre,
          precio_mensual_orientativo: d.paqueteBase.precioMensual,
          precio_anual_orientativo: d.paqueteBase.precioAnual,
          jornadas_incluidas: d.paqueteBase.jornadasIncluidas,
        },
        ciclo: d.ciclo,
        jornadas: d.jornadas,
        precio: d.precio,
        valida_hasta: d.validaHasta,
        notas: d.notas,
        tiene_pdf: d.tienePdf,
        items: d.items.map((i) => ({
          producto_id: i.productoId,
          titulo: i.titulo,
          sku: i.sku,
          cantidad: i.cantidad,
          activo: i.activo,
          disponibles_deposito: i.disponiblesDeposito,
          stock_minorista: i.stockMinorista,
        })),
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Paso 6: "Previsualizar PDF" (BORRADOR; no guarda ni cambia el estado). */
  @Post(':id/previsualizacion')
  @HttpCode(200)
  async vistaPrevia(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body(new ZodValidationPipe(presupuestoSchema)) body: PresupuestoBody,
  ): Promise<StreamableFile> {
    try {
      const pdf = await this.previsualizar.ejecutar(id, condiciones(body));
      return new StreamableFile(pdf, { type: 'application/pdf', disposition: 'inline; filename="presupuesto-borrador.pdf"' });
    } catch (e) {
      mapearError(e);
    }
  }

  /** Pasos 7–12 (A2, A3, A6, A7): emite y envía el Presupuesto Formal. */
  @Post(':id/emision')
  @HttpCode(200)
  async emitirPresupuesto(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body(new ZodValidationPipe(presupuestoSchema)) body: PresupuestoBody,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      const r = await this.emitir.ejecutar({
        cotizacionId: id,
        adminId: req.autenticado.id,
        condiciones: condiciones(body),
        confirmarFlotaInsuficiente: body.confirmar_flota_insuficiente,
      });
      return { numero: r.numero, institucion: r.institucion, valida_hasta: r.validaHasta, revision: r.revision };
    } catch (e) {
      mapearError(e);
    }
  }

  /** A4: rechazar o desestimar una solicitud (requested → rejected). */
  @Post(':id/rechazo')
  @HttpCode(200)
  async rechazarSolicitud(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body(new ZodValidationPipe(rechazoSchema)) body: RechazoBody,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      return await this.rechazar.ejecutar({ cotizacionId: id, adminId: req.autenticado.id, motivo: body.motivo });
    } catch (e) {
      mapearError(e);
    }
  }

  /** A5: "Duplicar como nueva cotización" (solo vencidas). */
  @Post(':id/duplicado')
  async duplicarVencida(@Req() req: RequestAutenticada, @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      const r = await this.duplicar.ejecutar({ cotizacionId: id, adminId: req.autenticado.id });
      return { cotizacion_id: r.cotizacionId, numero: r.numero };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Paso 12 / RNF-02: enlace firmado y de vida corta al PDF emitido. */
  @Get(':id/pdf')
  async pdf(@Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    try {
      const r = await this.descargar.ejecutar(id);
      return { url: r.url, numero: r.numero, expira_en_segundos: r.expiraEnSegundos };
    } catch (e) {
      mapearError(e);
    }
  }
}
