/** CU-32 (v2) · Reglas puras del Backoffice de órdenes B2C. */
import type { EstadoPedido } from './pedido';

export type MedioPago = 'mercado_pago' | 'bank_transfer';
export type AccionOrden = 'confirmar_pago' | 'preparar' | 'despachar' | 'entregar' | 'cancelar' | 'corregir_tracking';
/** Acciones que avanzan la secuencia (las otras dos tienen su propio caso de uso). */
export type AccionAvance = 'confirmar_pago' | 'preparar' | 'despachar' | 'entregar';

/** Paso 5 / RN-32.1 / RN-32.3 / V26: acciones habilitadas según el estado y el medio de pago. */
export function accionesPermitidas(estado: EstadoPedido, medio: MedioPago): AccionOrden[] {
  switch (estado) {
    // RN-32.3: Mercado Pago se confirma solo por webhook; a mano, únicamente transferencias.
    case 'pending':
      return medio === 'bank_transfer' ? ['confirmar_pago', 'cancelar'] : ['cancelar'];
    case 'under_review': // V26: estado v1 (monto distinto o falta de stock al pagar), solo se cancela.
      return ['cancelar'];
    case 'paid':
      return ['preparar', 'cancelar'];
    case 'preparing':
      return ['despachar', 'cancelar'];
    case 'shipped':
      return ['entregar', 'corregir_tracking'];
    default: // delivered y cancelled son terminales.
      return [];
  }
}

/** RN-32.1: estado de origen exigido y destino de cada avance. */
export const AVANCES: Record<AccionAvance, { desde: EstadoPedido; hacia: EstadoPedido; evento: string }> = {
  confirmar_pago: { desde: 'pending', hacia: 'paid', evento: 'order_transfer_approved' },
  preparar: { desde: 'paid', hacia: 'preparing', evento: 'order_preparing' },
  despachar: { desde: 'preparing', hacia: 'shipped', evento: 'order_shipped' },
  entregar: { desde: 'shipped', hacia: 'delivered', evento: 'order_delivered' },
};

export const TRACKING_MAX = 120;
const TRACKING_RE = /^[A-Za-z0-9]+$/;

/** Paso 7 / RN-32.2: obligatorio, alfanumérico y de hasta 120 caracteres. */
export function validarTracking(codigo: string): string | null {
  const c = codigo.trim();
  if (c === '') return 'Ingresá el código de seguimiento.';
  if (c.length > TRACKING_MAX) return `El código de seguimiento admite hasta ${TRACKING_MAX} caracteres.`;
  if (!TRACKING_RE.test(c)) return 'El código de seguimiento solo admite letras y números, sin espacios ni símbolos.';
  return null;
}

/** A4 / A6: motivo obligatorio. */
export function validarMotivo(motivo: string): string | null {
  const m = motivo.trim();
  if (m === '') return 'Indicá el motivo.';
  if (m.length > 500) return 'El motivo admite hasta 500 caracteres.';
  return null;
}

/** A4: la orden ya había cobrado → el correo al comprador menciona el reembolso. */
export const cobrada = (estado: EstadoPedido): boolean => estado === 'paid' || estado === 'preparing' || estado === 'under_review';

/**
 * Paso 5: totales derivados de las líneas. `order_items.unit_price` guarda el precio unitario YA
 * descontado (lo que se cobró, `calcularCarrito`), junto al % aplicado; el precio de lista se
 * reconstruye. Con 100 % de descuento el precio de lista no es recuperable y se informa igual al neto.
 */
export function totalesLinea(precioUnitarioCobrado: number, cantidad: number, descuentoPct: number): { lista: number; bruto: number; descuento: number; neto: number } {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const neto = r2(precioUnitarioCobrado * cantidad);
  const lista = descuentoPct > 0 && descuentoPct < 100 ? r2(precioUnitarioCobrado / (1 - descuentoPct / 100)) : precioUnitarioCobrado;
  const bruto = r2(lista * cantidad);
  return { lista, bruto, descuento: r2(bruto - neto), neto };
}
