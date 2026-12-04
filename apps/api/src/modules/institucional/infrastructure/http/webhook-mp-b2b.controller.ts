import { Controller, Headers, HttpCode, Logger, Post, Query, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { firmaWebhookMpEsValida } from '../../../../platform/security/mp-webhook-signature';
import { ProcesarPagoMercadoPagoB2B, type ResultadoPagoB2B } from '../../application/pago-mp-b2b';

/** `data.id` = payment_id: es lo que firma MP (el body no participa de la firma). */
const webhookQuerySchema = z.object({ 'data.id': z.string().min(1) });
type WebhookQuery = z.infer<typeof webhookQuerySchema>;

/**
 * CU-18 A6 · Webhook de Mercado Pago para pagos de suscripción B2B. Decisión del usuario
 * (2026-12-03): dirección propia, separada del checkout B2C (RN-01). Misma verificación de firma
 * (RNF-04): firma inválida → 401 y no se toca nada; válida → 200 siempre (idempotente), para que
 * MP no reintente un aviso que ya se procesó.
 */
@Controller('webhooks/mercadopago/b2b')
export class WebhookMercadoPagoB2BController {
  private readonly logger = new Logger(WebhookMercadoPagoB2BController.name);

  constructor(private readonly procesar: ProcesarPagoMercadoPagoB2B) {}

  @Post()
  @HttpCode(200)
  async recibir(
    @Query(new ZodValidationPipe(webhookQuerySchema)) query: WebhookQuery,
    @Headers('x-signature') xSignature: string | undefined,
    @Headers('x-request-id') xRequestId: string | undefined,
  ): Promise<{ resultado: ResultadoPagoB2B }> {
    const dataId = query['data.id'];
    const valida = firmaWebhookMpEsValida({ xSignature, xRequestId, dataId, secret: process.env.MP_WEBHOOK_SECRET ?? '' });
    if (!valida) {
      this.logger.warn(`Webhook MP B2B con firma inválida descartado (x-request-id=${xRequestId ?? '?'})`);
      throw new UnauthorizedException('Firma de webhook inválida');
    }
    return { resultado: await this.procesar.ejecutar(dataId) };
  }
}
