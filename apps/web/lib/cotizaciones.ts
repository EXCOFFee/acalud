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
  })
    .format(new Date(instante))
    // V150/V154: espacios duros dentro de la hora («3:52 a. m.»). En una tabla angosta la fecha se
    // parte solo después de la coma (fecha arriba, hora abajo) y nunca deja «m.» en otro renglón.
    // Chromium separa «a.» y «m.» con un espacio común (Node, con uno duro): se cubren los dos.
    .replace(/(\d{1,2}:\d{2})\s([ap])\.\s?m\./, '$1\u00a0$2.\u00a0m.');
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

/** CU-34 · Etiquetas de estado de suscripciones, tickets y pagos (Backoffice). */
export const ESTADOS_SUSCRIPCION: Record<string, { etiqueta: string; variante: 'marca' | 'neutra' | 'ok' | 'off' }> = {
  pending_payment: { etiqueta: 'Pendiente de activación', variante: 'marca' },
  active: { etiqueta: 'Activa', variante: 'ok' },
  past_due: { etiqueta: 'En mora', variante: 'off' },
  cancellation_requested: { etiqueta: 'Baja solicitada', variante: 'neutra' },
  retrieving: { etiqueta: 'En retiro', variante: 'neutra' },
  closed: { etiqueta: 'Cerrada', variante: 'off' },
  cancelled: { etiqueta: 'Cancelada', variante: 'off' },
};
export const ESTADOS_TICKET: Record<string, { etiqueta: string; variante: 'marca' | 'neutra' | 'ok' | 'off' }> = {
  open: { etiqueta: 'Abierto', variante: 'marca' },
  scheduled: { etiqueta: 'Agendado', variante: 'neutra' },
  in_progress: { etiqueta: 'En curso', variante: 'neutra' },
  resolved: { etiqueta: 'Resuelto', variante: 'ok' },
  closed: { etiqueta: 'Cerrado', variante: 'off' },
};
export const TIPOS_TICKET: Record<string, string> = {
  maintenance: 'Mantenimiento',
  replacement: 'Reposición',
  special_workshop: 'Jornada especial',
  retrieval: 'Recupero',
};
export const ESTADOS_PAGO: Record<string, { etiqueta: string; variante: 'marca' | 'ok' | 'off' }> = {
  pending_review: { etiqueta: 'Por revisar', variante: 'marca' },
  approved: { etiqueta: 'Aprobado', variante: 'ok' },
  rejected: { etiqueta: 'Rechazado', variante: 'off' },
};
export const METODOS_PAGO: Record<string, string> = { transfer: 'Transferencia', purchase_order: 'Orden de compra', mercado_pago: 'Mercado Pago' };
