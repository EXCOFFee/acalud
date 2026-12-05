import { precioARS } from '@/components/site-nav';
import type { EstadoSuscripcion } from '@/lib/api';

export const ESTADOS_SUSCRIPCION: Record<EstadoSuscripcion, string> = {
  pending_payment: 'Pendiente de pago',
  active: 'Activa',
  past_due: 'En mora',
  cancellation_requested: 'Baja solicitada',
  retrieving: 'En recupero',
  closed: 'Cerrada',
  cancelled: 'Cancelada',
};

export const UBICACIONES: { clave: string; etiqueta: string }[] = [
  { clave: 'warehouse', etiqueta: 'Depósito' },
  { clave: 'assigned_to_school', etiqueta: 'En escuelas' },
  { clave: 'on_loan', etiqueta: 'En préstamo' },
  { clave: 'in_maintenance', etiqueta: 'En mantenimiento' },
  { clave: 'pending_retrieval', etiqueta: 'Pendiente de recupero' },
  { clave: 'lost', etiqueta: 'Extraviados' },
  { clave: 'transferred_to_retail', etiqueta: 'Transferidos a venta B2C' },
];

export const CONDICIONES: { clave: string; etiqueta: string }[] = [
  { clave: 'intact', etiqueta: 'Intactos' },
  { clave: 'incomplete', etiqueta: 'Incompletos' },
  { clave: 'damaged', etiqueta: 'Dañados' },
  { clave: 'retired', etiqueta: 'Dados de baja' },
];

/** A3: indicador literal del CU. */
export const MARGEN_ESTIMADO = 'Margen estimado — sin lote de compra registrado';
/** A5 y A6: textos literales del CU. */
export const RANGO_INVALIDO = 'La fecha inicial no puede ser posterior a la fecha final.';
export const NO_DISPONIBLE = 'No pudimos consolidar las métricas comerciales en este momento. Probá con un rango temporal más acotado';

export const num = (n: number): string => n.toLocaleString('es-AR');
/** A2: los porcentajes sin denominador se muestran como "N/D". */
export const pct = (n: number | null): string => (n === null ? 'N/D' : `${n.toLocaleString('es-AR', { maximumFractionDigits: 2 })} %`);
export const pesos = (n: number | null): string => (n === null ? '—' : precioARS(n));

/** Fecha calendario en Buenos Aires, desplazada `dias`. */
export function diaArgentina(dias = 0, base = new Date()): string {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(base);
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Paso 3: atajos de período. */
export function rangoAtajo(atajo: '30' | '90' | 'anio'): { desde: string; hasta: string } {
  const hasta = diaArgentina();
  if (atajo === 'anio') return { desde: `${hasta.slice(0, 4)}-01-01`, hasta };
  return { desde: diaArgentina(atajo === '30' ? -29 : -89), hasta };
}
