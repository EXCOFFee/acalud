import type { EstadoCotizacion } from '@/lib/api';

// Piezas compartidas por el Backoffice (CU-33) y la pantalla del Encargado (CU-18).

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

/**
 * Abre un PDF en otra pestaña. La pestaña se abre en el mismo clic (antes del `await`): si se
 * abriera después, el navegador la bloquearía como ventana emergente. Si igual la bloquea, se
 * navega en la pestaña actual.
 */
export async function abrirPdf(obtener: () => Promise<string | Blob>): Promise<void> {
  const ventana = window.open('', '_blank');
  if (ventana) ventana.opener = null;
  try {
    const r = await obtener();
    const url = typeof r === 'string' ? r : URL.createObjectURL(r);
    if (typeof r !== 'string') setTimeout(() => URL.revokeObjectURL(url), 60_000);
    if (ventana) ventana.location.href = url;
    else window.location.assign(url);
  } catch (e) {
    ventana?.close();
    throw e;
  }
}
