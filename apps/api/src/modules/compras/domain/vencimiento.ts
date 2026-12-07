import type { MedioPago } from './orden-admin';
import { VIGENCIA_TRANSFERENCIA_HORAS } from './transferencia';

/**
 * V1 · Vencimiento automático de órdenes B2C `pending`.
 *  - Mercado Pago: 24 horas corridas desde la creación (CU-12 A4/A6).
 *  - Transferencia: 48 horas HÁBILES (CU-12 A2), contadas solo de lunes a viernes en hora de
 *    Argentina (V86, decisión del usuario); no hay calendario de feriados. Y si el comprador ya subió
 *    el comprobante, la orden espera la revisión del Backoffice y no vence (V87, decisión del usuario).
 */
export const VIGENCIA_MERCADO_PAGO_HORAS = 24;

const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;
/** Argentina no tiene horario de verano: el desfase con UTC es fijo (UTC-3). */
const DESFASE_AR_MS = -3 * HORA_MS;

/** Fecha "local Argentina" representada en UTC: sus getUTC* leen la hora de pared argentina. */
const aLocal = (f: Date): Date => new Date(f.getTime() + DESFASE_AR_MS);
const deLocal = (f: Date): Date => new Date(f.getTime() - DESFASE_AR_MS);
const esFinDeSemana = (local: Date): boolean => local.getUTCDay() === 0 || local.getUTCDay() === 6;

/**
 * Suma `horas` contando solo el tiempo de lunes a viernes (hora argentina). El sábado y el domingo
 * el reloj se detiene y sigue el lunes a las 00:00.
 */
export function sumarHorasHabiles(desde: Date, horas: number): Date {
  let local = aLocal(desde);
  let restante = horas * HORA_MS;
  for (;;) {
    if (esFinDeSemana(local)) {
      // Salta a las 00:00 del siguiente día; el bucle repite hasta llegar al lunes.
      local = new Date(Math.floor(local.getTime() / DIA_MS) * DIA_MS + DIA_MS);
      continue;
    }
    const finDelDia = Math.floor(local.getTime() / DIA_MS) * DIA_MS + DIA_MS;
    const disponible = finDelDia - local.getTime();
    if (restante <= disponible) return deLocal(new Date(local.getTime() + restante));
    restante -= disponible;
    local = new Date(finDelDia);
  }
}

/** Instante en que vence la reserva de una orden `pending`; `null` si no vence (transferencia con comprobante). */
export function venceEn(orden: { medio: MedioPago; creada: Date; tieneComprobante: boolean }): Date | null {
  if (orden.medio === 'mercado_pago') return new Date(orden.creada.getTime() + VIGENCIA_MERCADO_PAGO_HORAS * HORA_MS);
  if (orden.tieneComprobante) return null;
  return sumarHorasHabiles(orden.creada, VIGENCIA_TRANSFERENCIA_HORAS);
}

export const estaVencida = (orden: { medio: MedioPago; creada: Date; tieneComprobante: boolean }, ahora: Date): boolean => {
  const vence = venceEn(orden);
  return vence !== null && vence.getTime() <= ahora.getTime();
};

export const MOTIVO_VENCIMIENTO: Record<MedioPago, string> = {
  mercado_pago: 'No recibimos el pago dentro de las 24 horas desde que hiciste el pedido.',
  bank_transfer: 'No recibimos el comprobante de la transferencia dentro de las 48 horas hábiles de reserva.',
};
