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
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { SolicitarCotizacion, VerOpcionesCotizacion } from '../../application/cotizaciones';
import { DescargarPresupuestoEncargado } from '../../application/presupuestos';
import {
  AprobarPresupuestoConComprobante,
  RechazarPresupuestoEncargado,
  VerPresupuestoEncargado,
  VerPresupuestosPorAprobar,
} from '../../application/aprobacion';
import { IniciarPagoMercadoPagoB2B } from '../../application/pago-mp-b2b';
import {
  CotizacionEnCurso,
  InstitucionSinNiveles,
  JuegosNoDisponibles,
  PaqueteNoDisponible,
  ComodatoNoAceptado,
  ComprobanteInvalido,
  ComprobanteNoAlmacenado,
  PagoOnlineNoDisponible,
  PlantelNoVisible,
  PresupuestoSinPdf,
  PresupuestoVencido,
  PresupuestoYaProcesado,
  SoloEncargadoApruebaPresupuesto,
  SoloEncargadoCotiza,
  SoloEncargadoDescargaPresupuesto,
} from '../../domain/errores';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PROBLEMA_COTIZACION_EN_CURSO = 'urn:acalud:problema:cotizacion-en-curso';
export const PROBLEMA_PRESUPUESTO_VENCIDO = 'urn:acalud:problema:presupuesto-vencido';
export const PROBLEMA_PRESUPUESTO_YA_PROCESADO = 'urn:acalud:problema:presupuesto-ya-procesado';

/** Campos de texto del multipart de aprobación (CU-18 pasos 5–7). */
const aprobacionSchema = z.object({
  metodo: z.enum(['transfer', 'purchase_order'], { message: 'Elegí el medio de pago.' }),
  // En multipart todo llega como texto.
  acepta_comodato: z.enum(['true', 'false']).default('false'),
});
type AprobacionBody = z.infer<typeof aprobacionSchema>;

/** A6: inicio del pago con Mercado Pago (la aceptación del comodato es obligatoria, RN-03). */
const pagoMpSchema = z.object({ acepta_comodato: z.boolean().default(false) });
type PagoMpBody = z.infer<typeof pagoMpSchema>;

/** A3: motivo opcional. */
const rechazoSchema = z.object({ motivo: z.string().trim().max(2000).nullish() });
type RechazoBody = z.infer<typeof rechazoSchema>;

interface ArchivoSubido {
  buffer: Buffer;
}

/** Cuerpo de POST (CU-17 pasos 5–7, A3). */
const solicitudSchema = z.object({
  paquete_id: z.string().uuid().nullish(), // null = composición a medida (A2)
  ciclo: z.enum(['monthly', 'annual'], { message: 'Elegí el ciclo de facturación (mensual o anual).' }),
  jornadas: z.number().int('Las jornadas deben ser un número entero.').min(0, 'Las jornadas no pueden ser negativas.').max(32767),
  items: z
    .array(
      z.object({
        producto_id: z.string().uuid(),
        cantidad: z.number().int().min(1, 'Cada juego debe tener una cantidad mayor a 0.').max(100000),
      }),
    )
    .min(1, 'Agregá al menos un juego a la solicitud.')
    .max(200)
    // RN-17.2: un mismo juego no se repite en dos líneas.
    .refine((l) => new Set(l.map((i) => i.producto_id)).size === l.length, 'Un juego no puede repetirse en la solicitud.'),
  confirmar_aunque_haya_en_curso: z.boolean().default(false), // A5
});
type SolicitudBody = z.infer<typeof solicitudSchema>;

function mapearError(error: unknown): never {
  if (error instanceof PlantelNoVisible) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof PresupuestoVencido) {
    throw new HttpException({ type: PROBLEMA_PRESUPUESTO_VENCIDO, title: 'Presupuesto vencido', detail: error.message }, 409); // A2
  }
  if (error instanceof PresupuestoYaProcesado) {
    throw new HttpException({ type: PROBLEMA_PRESUPUESTO_YA_PROCESADO, title: 'Presupuesto ya procesado', detail: error.message }, 409); // A5
  }
  if (error instanceof ComodatoNoAceptado || error instanceof ComprobanteInvalido) {
    throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422); // A4
  }
  if (error instanceof PagoOnlineNoDisponible) throw new HttpException({ title: 'Servicio no disponible', detail: error.message }, 503); // A6
  if (error instanceof ComprobanteNoAlmacenado) throw new HttpException({ title: 'Servicio no disponible', detail: error.message }, 503); // A7
  if (error instanceof PresupuestoSinPdf) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof SoloEncargadoApruebaPresupuesto) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403);
  if (error instanceof SoloEncargadoDescargaPresupuesto) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403);
  if (error instanceof SoloEncargadoCotiza) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403); // A1
  if (error instanceof InstitucionSinNiveles) throw new HttpException({ title: 'Conflicto', detail: error.message }, 409);
  if (error instanceof CotizacionEnCurso) {
    throw new HttpException({ type: PROBLEMA_COTIZACION_EN_CURSO, title: 'Solicitud en curso', detail: error.message }, 409);
  }
  if (error instanceof PaqueteNoDisponible || error instanceof JuegosNoDisponibles) {
    throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422); // A4
  }
  throw error;
}

/** CU-17 (v2) · Solicitar Cotización de Suscripción B2B (Encargado Institucional). */
@Controller('instituciones/:institucion_id/cotizaciones')
@UseGuards(AuthGuard)
export class CotizacionesController {
  constructor(
    private readonly verOpciones: VerOpcionesCotizacion,
    private readonly solicitar: SolicitarCotizacion,
    private readonly descargarPresupuesto: DescargarPresupuestoEncargado,
    private readonly porAprobar: VerPresupuestosPorAprobar,
    private readonly verPresupuesto: VerPresupuestoEncargado,
    private readonly aprobar: AprobarPresupuestoConComprobante,
    private readonly rechazar: RechazarPresupuestoEncargado,
    private readonly iniciarPagoMp: IniciarPagoMercadoPagoB2B,
  ) {}

  @Get('opciones')
  async opciones(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const o = await this.verOpciones.ejecutar({ institucionId, usuarioId: req.autenticado.id });
      return {
        paquetes: o.paquetes.map((p) => ({
          id: p.id,
          nombre: p.nombre,
          descripcion: p.descripcion,
          nivel: p.nivelNombre,
          precio_mensual_orientativo: p.precioMensual,
          precio_anual_orientativo: p.precioAnual,
          jornadas_incluidas: p.jornadasIncluidas,
          items: p.items.map((i) => ({ producto_id: i.productoId, titulo: i.titulo, cantidad: i.cantidad })),
        })),
        catalogo: o.catalogo.map((j) => ({
          producto_id: j.id,
          titulo: j.titulo,
          editorial: j.editorial,
          niveles: j.niveles,
          imagen_url: j.imagenUrl,
        })),
        datos_administrativos: {
          razon_social: o.datosAdministrativos.razonSocial,
          cuit: o.datosAdministrativos.cuit,
          entidad_facturacion: o.datosAdministrativos.entidadFacturacion,
        },
        en_curso: o.enCurso ? { numero: o.enCurso.numero } : null,
      };
    } catch (e) {
      mapearError(e);
    }
  }

  @Post()
  async crear(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Body(new ZodValidationPipe(solicitudSchema)) body: SolicitudBody,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      return await this.solicitar.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        paqueteId: body.paquete_id ?? null,
        ciclo: body.ciclo,
        jornadas: body.jornadas,
        items: body.items.map((i) => ({ productoId: i.producto_id, cantidad: i.cantidad })),
        confirmarAunqueHayaEnCurso: body.confirmar_aunque_haya_en_curso,
      });
    } catch (e) {
      mapearError(e);
    }
  }

  /** CU-33 RNF-02 (acceso del CU-18): el Encargado descarga el PDF del presupuesto de su escuela. */
  @Get(':cotizacion_id/pdf')
  async pdf(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Param('cotizacion_id') cotizacionId: string,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(cotizacionId)) mapearError(new PlantelNoVisible());
    try {
      const r = await this.descargarPresupuesto.ejecutar({ institucionId, cotizacionId, usuarioId: req.autenticado.id });
      return { url: r.url, numero: r.numero, expira_en_segundos: r.expiraEnSegundos };
    } catch (e) {
      mapearError(e);
    }
  }

  /** CU-18 paso 1: presupuestos enviados y vigentes, esperando aprobación (los vencidos pasan a expired, A2). */
  @Get('por-aprobar')
  async presupuestosPorAprobar(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const lista = await this.porAprobar.ejecutar({ institucionId, usuarioId: req.autenticado.id });
      return {
        presupuestos: lista.map((p) => ({
          id: p.id,
          numero: p.numero,
          emitido_en: p.emitidoEn.toISOString(),
          valida_hasta: p.validaHasta,
          precio: p.precio,
          ciclo: p.ciclo,
        })),
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /**
   * CU-18 pasos 4–11 (A2, A4, A5, A7): aprobar y registrar el pago por transferencia u orden de
   * compra. multipart/form-data: `metodo`, `acepta_comodato` y el archivo `comprobante`.
   * El tope de multer es más alto que el de negocio (5 MB) para responder con el error del CU.
   */
  @Post(':cotizacion_id/aprobacion')
  @HttpCode(201)
  @UseInterceptors(FileInterceptor('comprobante', { limits: { fileSize: 6 * 1024 * 1024, files: 1 } }))
  async aprobarPresupuesto(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Param('cotizacion_id') cotizacionId: string,
    @Body(new ZodValidationPipe(aprobacionSchema)) body: AprobacionBody,
    @UploadedFile() archivo: ArchivoSubido | undefined,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(cotizacionId)) mapearError(new PlantelNoVisible());
    try {
      const r = await this.aprobar.ejecutar({
        institucionId,
        cotizacionId,
        usuarioId: req.autenticado.id,
        metodo: body.metodo,
        aceptaComodato: body.acepta_comodato === 'true',
        comprobante: archivo?.buffer ?? null,
      });
      return { suscripcion_id: r.suscripcionId, numero: r.numero };
    } catch (e) {
      mapearError(e);
    }
  }

  /** CU-18 A6: "Pagar con Mercado Pago" → URL de la pasarela. La aprobación la confirma el webhook. */
  @Post(':cotizacion_id/pago-mercado-pago')
  @HttpCode(201)
  async pagarConMercadoPago(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Param('cotizacion_id') cotizacionId: string,
    @Body(new ZodValidationPipe(pagoMpSchema)) body: PagoMpBody,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(cotizacionId)) mapearError(new PlantelNoVisible());
    try {
      const r = await this.iniciarPagoMp.ejecutar({ institucionId, cotizacionId, usuarioId: req.autenticado.id, aceptaComodato: body.acepta_comodato });
      return { url_pago: r.urlPago };
    } catch (e) {
      mapearError(e);
    }
  }

  /** CU-18 A3: el Encargado rechaza el presupuesto (motivo opcional). */
  @Post(':cotizacion_id/rechazo')
  @HttpCode(200)
  async rechazarPresupuesto(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Param('cotizacion_id') cotizacionId: string,
    @Body(new ZodValidationPipe(rechazoSchema)) body: RechazoBody,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(cotizacionId)) mapearError(new PlantelNoVisible());
    try {
      return await this.rechazar.ejecutar({ institucionId, cotizacionId, usuarioId: req.autenticado.id, motivo: body.motivo || null });
    } catch (e) {
      mapearError(e);
    }
  }

  /** CU-18 pasos 2–3 (A1, A2): resumen definitivo del presupuesto para el Encargado. */
  @Get(':cotizacion_id')
  async presupuesto(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Param('cotizacion_id') cotizacionId: string,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(cotizacionId)) mapearError(new PlantelNoVisible());
    try {
      const p = await this.verPresupuesto.ejecutar({ institucionId, cotizacionId, usuarioId: req.autenticado.id });
      return {
        id: p.id,
        numero: p.numero,
        estado: p.estado,
        emitido_en: p.emitidoEn.toISOString(),
        valida_hasta: p.validaHasta,
        institucion: {
          razon_social: p.institucion.razonSocial,
          cuit: p.institucion.cuit,
          entidad_facturacion: p.institucion.entidadFacturacion,
        },
        items: p.items,
        jornadas: p.jornadas,
        ciclo: p.ciclo,
        precio: p.precio,
        notas: p.notas,
        tiene_pdf: p.tienePdf,
        transferencia: p.transferencia,
      };
    } catch (e) {
      mapearError(e);
    }
  }
}
