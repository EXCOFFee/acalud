/**
 * Puerto `PaymentProvider` (ADR-006). El dominio de Compras habla con la pasarela de pago a
 * través de esta interfaz, nunca del SDK del proveedor. Adapter fijo: Mercado Pago (sandbox);
 * sin fallback por diseño (Visión §9). El dominio importa el puerto, jamás el adapter.
 */
export interface CrearPreferenciaInput {
  /** `external_reference` de MP: el pedido B2C (CU-12) o la cotización B2B (CU-18 A6). */
  readonly pedido_id: string;
  readonly monto_total: number;
  readonly descripcion: string;
  /**
   * Webhook propio de este pago. Sin él, el del checkout B2C. Decisión del usuario (2026-12-03):
   * los pagos de suscripción B2B avisan a /webhooks/mercadopago/b2b (RN-01: no se mezclan).
   */
  readonly url_notificacion?: string | undefined;
  /** A dónde vuelve el navegador al terminar en MP. Sin él, el resultado del checkout B2C. */
  readonly url_retorno?: string | undefined;
}

export interface PreferenciaDePago {
  readonly preferencia_id: string;
  readonly init_point: string;
}

export type EstadoPagoExterno = 'approved' | 'rejected' | 'pending';

export interface PagoExterno {
  readonly payment_id: string;
  readonly estado: EstadoPagoExterno;
  readonly monto: number;
  /** `external_reference` de MP = pedido_id: liga el pago con el pedido (CU-012). */
  readonly referencia_externa: string;
}

export interface PaymentProvider {
  /** Crea la preferencia de pago referenciando el pedido (external_reference = pedido_id). */
  crearPreferencia(input: CrearPreferenciaInput): Promise<PreferenciaDePago>;
  /** Reconciliación server-to-server (3.2): estado autoritativo del pago por payment_id. */
  consultarPago(payment_id: string): Promise<PagoExterno>;
}

/** Token de inyección de dependencias (NestJS) del puerto. */
export const PAYMENT_PROVIDER = Symbol('PaymentProvider');
