import type { EstadoCotizacion } from '@/lib/api';

/** Estados de b2b_quotes con el nombre que usa el CU-33 (paso 3). */
export const ESTADOS: Record<EstadoCotizacion, { etiqueta: string; variante: 'marca' | 'neutra' | 'ok' | 'off' }> = {
  requested: { etiqueta: 'Solicitada', variante: 'marca' },
  sent: { etiqueta: 'Enviada', variante: 'neutra' },
  approved: { etiqueta: 'Aprobada', variante: 'ok' },
  rejected: { etiqueta: 'Rechazada', variante: 'off' },
  expired: { etiqueta: 'Vencida', variante: 'off' },
};

export const CICLOS = { monthly: 'Mensual', annual: 'Anual' } as const;

/**
 * `valida_hasta` es una fecha de calendario (AAAA-MM-DD), no un instante. Se arma el instante de
 * esa medianoche en UTC y se formatea también en UTC: así `Intl` nunca la corre un día por la zona
 * horaria del navegador (Modern Web Guidance: fechas sin zona, sin deriva).
 */
const FECHA_UTC = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
export function fechaCalendario(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number);
  return FECHA_UTC.format(Date.UTC(a!, m! - 1, d!));
}

/** `solicitada_en` sí es un instante: se muestra en la hora de Argentina, explícita. */
export function fechaHora(instante: string): string {
  return new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Argentina/Buenos_Aires',
  }).format(new Date(instante));
}

/** Hoy en Argentina como AAAA-MM-DD (para el `min` del campo de vigencia; el servidor revalida). */
export function hoyArgentina(): string {
  // en-CA formatea justo como AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
}
