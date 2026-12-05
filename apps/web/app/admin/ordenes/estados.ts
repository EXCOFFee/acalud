import type { EstadoOrden, MedioPagoOrden } from '@/lib/api';

/** CU-32 · Etiquetas en lenguaje claro de los estados, medios e hitos de la orden. */
export const ESTADOS_ORDEN: Record<EstadoOrden, { etiqueta: string; variante: 'marca' | 'neutra' | 'ok' | 'off' }> = {
  pending: { etiqueta: 'Pendiente de pago', variante: 'marca' },
  under_review: { etiqueta: 'En revisión', variante: 'off' },
  paid: { etiqueta: 'Pagada', variante: 'ok' },
  preparing: { etiqueta: 'En preparación', variante: 'marca' },
  shipped: { etiqueta: 'Despachada', variante: 'neutra' },
  delivered: { etiqueta: 'Entregada', variante: 'ok' },
  cancelled: { etiqueta: 'Cancelada', variante: 'off' },
};

export const MEDIOS: Record<MedioPagoOrden, string> = { mercado_pago: 'Mercado Pago', bank_transfer: 'Transferencia' };

export const HITOS: Record<string, string> = {
  order_transfer_approved: 'Pago por transferencia confirmado',
  order_preparing: 'Preparación iniciada',
  order_shipped: 'Despachada',
  order_tracking_updated: 'Código de seguimiento corregido',
  order_delivered: 'Entregada',
  order_cancelled: 'Cancelada',
  // Eventos v1 del pago con Mercado Pago (CU-12).
  PagoAprobado: 'Pago aprobado por Mercado Pago',
  PagoRechazado: 'Pago rechazado por Mercado Pago',
  PagoEnRevision: 'Pago en revisión (monto distinto)',
  PedidoEnRevision: 'Pedido en revisión (sin stock al pagar)',
  StockDescontado: 'Stock descontado',
};
