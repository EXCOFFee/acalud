import { Global, Module } from '@nestjs/common';
import { PAYMENT_PROVIDER } from './payment-provider.port';
import { crearPaymentProvider } from './payment-provider.factory';

/**
 * Pasarela de pago compartida (ADR-006). Vive en `platform/` porque la usan dos contextos sin
 * cruzarse entre sí: Compras (CU-12, checkout B2C) e Institucional (CU-18 A6, suscripción B2B).
 */
@Global()
@Module({
  providers: [{ provide: PAYMENT_PROVIDER, useFactory: () => crearPaymentProvider() }],
  exports: [PAYMENT_PROVIDER],
})
export class PagosModule {}
