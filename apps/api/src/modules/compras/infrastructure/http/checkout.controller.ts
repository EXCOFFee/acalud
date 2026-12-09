import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Logger,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { toleranciaWebhookMp, verificarWebhookMp } from '../../../../platform/security/mp-webhook-signature';
import { AdjuntarComprobantePedido, VerMediosDePago } from '../../application/comprobante-pedido';
import { type CheckoutIniciado, IniciarCheckout } from '../../application/iniciar-checkout';
import { ProcesarPago } from '../../application/procesar-pago';
import {
  CarritoNoCheckouteable,
  CodigoPostalInvalido,
  ComprobanteInvalido,
  ComprobanteNoAdmitido,
  ImportesActualizados,
  ItemsEnvioNoDisponibles,
  OrdenNoEncontrada,
  PagoIndisponible,
  ProveedorLogisticoNoDisponible,
  StockAlConfirmar,
  TransferenciaNoDisponible,
} from '../../domain/errores';
import type { ResultadoPago } from '../../domain/pedido';
import { type CheckoutInput, checkoutSchema, type WebhookQuery, webhookQuerySchema } from './esquemas';

/** CU-12 A3: algún juego se quedó sin stock al confirmar. */
export const PROBLEMA_CHECKOUT_SIN_STOCK = 'urn:acalud:problema:checkout-sin-stock';
/** CU-12 A7: cambiaron los importes entre el resumen y la confirmación. */
export const PROBLEMA_IMPORTES_ACTUALIZADOS = 'urn:acalud:problema:importes-actualizados';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Archivo que deja multer en memoria. */
interface ArchivoSubido {
  buffer: Buffer;
}

function mapearError(error: unknown): never {
  if (error instanceof StockAlConfirmar) {
    throw new HttpException({ type: PROBLEMA_CHECKOUT_SIN_STOCK, title: 'Sin stock', detail: error.message, juegos: error.juegos }, 409);
  }
  if (error instanceof ImportesActualizados) {
    throw new HttpException({ type: PROBLEMA_IMPORTES_ACTUALIZADOS, title: 'Importes actualizados', detail: error.message, resumen: error.resumen }, 409);
  }
  if (
    error instanceof CarritoNoCheckouteable ||
    error instanceof CodigoPostalInvalido ||
    error instanceof ItemsEnvioNoDisponibles ||
    error instanceof TransferenciaNoDisponible ||
    error instanceof ComprobanteInvalido
  ) {
    throw new HttpException({ title: 'No se puede continuar', detail: error.message }, 422);
  }
  if (error instanceof OrdenNoEncontrada) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof ComprobanteNoAdmitido) throw new HttpException({ title: 'No se puede adjuntar', detail: error.message }, 409);
  if (error instanceof PagoIndisponible) {
    throw new HttpException({ title: 'Pago indisponible', detail: error.message }, 503);
  }
  // CU-11 A4: el checkout cotiza el envío igual que /shipping/calculate.
  if (error instanceof ProveedorLogisticoNoDisponible) {
    throw new HttpException({ title: 'Servicio no disponible', detail: error.message }, 503);
  }
  throw error;
}

/** BC Compras · Checkout B2C (CU-12 v2): medios de pago, confirmación, comprobante y webhook. */
@Controller()
export class CheckoutController {
  private readonly logger = new Logger(CheckoutController.name);

  constructor(
    private readonly iniciar: IniciarCheckout,
    private readonly procesar: ProcesarPago,
    private readonly medios: VerMediosDePago,
    private readonly adjuntar: AdjuntarComprobantePedido,
  ) {}

  /** Paso 3 (Paso 2 del checkout) y A2: medios de pago y datos para transferir. */
  @Get('checkout/medios-de-pago')
  @UseGuards(AuthGuard)
  mediosDePago() {
    return this.medios.ejecutar();
  }

  @Post('checkout')
  @UseGuards(AuthGuard)
  @HttpCode(201)
  async checkout(
    @Req() req: RequestAutenticada,
    @Body(new ZodValidationPipe(checkoutSchema)) body: CheckoutInput,
  ): Promise<CheckoutIniciado> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      return await this.iniciar.ejecutar({
        cuentaId: req.autenticado.id,
        medioPago: body.medio_pago,
        modalidadEnvio: body.modalidad_envio,
        codigoPostal: body.codigo_postal ?? null,
        domicilio: body.domicilio ?? null,
        totalEsperado: body.total_esperado,
      });
    } catch (error) {
      mapearError(error);
    }
  }

  /**
   * CU-12 A2 / CU-13 A3 (V51): comprobante de la transferencia (multipart, campo `comprobante`).
   * El tope de multer es más alto que el de negocio (5 MB) para responder con el error del CU.
   */
  @Post('pedidos/:id/comprobante')
  @UseGuards(AuthGuard)
  @HttpCode(201)
  @UseInterceptors(FileInterceptor('comprobante', { limits: { fileSize: 6 * 1024 * 1024, files: 1 } }))
  async comprobante(
    @Req() req: RequestAutenticada,
    @Param('id') pedidoId: string,
    @UploadedFile() archivo: ArchivoSubido | undefined,
  ): Promise<{ numero: string; comprobante_cargado: true }> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(pedidoId)) mapearError(new OrdenNoEncontrada());
    try {
      const r = await this.adjuntar.ejecutar({ cuentaId: req.autenticado.id, pedidoId, archivo: archivo?.buffer ?? null });
      return { numero: r.numero, comprobante_cargado: true };
    } catch (error) {
      mapearError(error);
    }
  }

  /**
   * Webhook de pago (CU-12 paso 9, A5, RNF-04). Idempotente y siempre 200 si la firma es válida
   * (MP no debe reintentar). La firma (`x-signature`) NO cubre el body — se verifica contra
   * `data.id` (query), `x-request-id` y el `ts` del propio header (firma inválida → 401 y alerta).
   */
  @Post('webhooks/mercadopago')
  @HttpCode(200)
  async webhook(
    @Query(new ZodValidationPipe(webhookQuerySchema)) query: WebhookQuery,
    @Headers('x-signature') xSignature: string | undefined,
    @Headers('x-request-id') xRequestId: string | undefined,
  ): Promise<{ resultado: ResultadoPago }> {
    const dataId = query['data.id'];
    const v = verificarWebhookMp({
      xSignature,
      xRequestId,
      dataId,
      secret: process.env.MP_WEBHOOK_SECRET ?? '',
      toleranciaS: toleranciaWebhookMp(),
    });
    if (!v.valida) {
      this.logger.warn(`Webhook MP descartado por ${v.motivo} (x-request-id=${xRequestId ?? '?'}, antigüedad del ts: ${v.antiguedadS ?? '?'} s)`);
      throw new UnauthorizedException('Firma de webhook inválida');
    }
    // B-8: se registra para medir cómo llegan los reintentos reales antes de fijar MP_WEBHOOK_TOLERANCIA_S.
    this.logger.log(`Webhook MP válido (x-request-id=${xRequestId ?? '?'}, antigüedad del ts: ${v.antiguedadS ?? '?'} s)`);
    const resultado = await this.procesar.ejecutar(dataId);
    return { resultado };
  }
}
