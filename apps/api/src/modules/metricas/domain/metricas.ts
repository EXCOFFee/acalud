/**
 * CU-36 (v2) · Ver Métricas Comerciales Internas — reglas puras del tablero.
 * Solo lectura (salvo la auditoría de la exportación, A4). Nunca toca datos del PI (RN-36.3).
 */

/** RN-36.1: únicamente estas órdenes cuentan como ingreso B2C efectivo. */
export const ESTADOS_INGRESO_B2C = ['paid', 'preparing', 'shipped', 'delivered'] as const;
/** Paso 4, sección 2: cotizaciones "emitidas" para la tasa de conversión. */
export const ESTADOS_COTIZACION_EMITIDA = ['sent', 'approved', 'rejected', 'expired'] as const;
export const ESTADOS_SUSCRIPCION = ['pending_payment', 'active', 'past_due', 'cancellation_requested', 'retrieving', 'closed', 'cancelled'] as const;
export type EstadoSuscripcion = (typeof ESTADOS_SUSCRIPCION)[number];
export const UBICACIONES = ['warehouse', 'assigned_to_school', 'on_loan', 'in_maintenance', 'pending_retrieval', 'lost', 'transferred_to_retail'] as const;
export const CONDICIONES = ['intact', 'incomplete', 'damaged', 'retired'] as const;

/** Sección 4: "próximas a vencer" = next_billing_date en los próximos 15 días (mismo criterio que CU-34). */
export const DIAS_PROXIMO_VENCIMIENTO = 15;
/** V31: umbral de stock crítico por defecto, ajustable desde el tablero. */
export const UMBRAL_STOCK_DEFECTO = 5;
/** A6: tope de cada consulta analítica antes de informar la demora. */
export const TIMEOUT_CONSULTA_MS = 8000;

export const MENSAJE_RANGO_INVALIDO = 'La fecha inicial no puede ser posterior a la fecha final.';
export const MENSAJE_METRICAS_NO_DISPONIBLES = 'No pudimos consolidar las métricas comerciales en este momento. Probá con un rango temporal más acotado';

/** Selector de editorial (paso 4, sección 1): una editorial puntual, toda la marca propia o todas las aliadas. */
export type FiltroEditorial = { tipo: 'propia' } | { tipo: 'aliadas' } | { tipo: 'una'; id: string };

export interface FiltroMetricas {
  desde: string; // YYYY-MM-DD (hora argentina)
  hasta: string;
  editorial?: FiltroEditorial | undefined;
  productoId?: string | undefined;
  /** V33: estos dos solo afectan a la cartera B2B y a la flota. */
  gestion?: 'estatal' | 'privada' | undefined;
  estadoSuscripcion?: EstadoSuscripcion | undefined;
  umbralStock: number;
}

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const r1 = (n: number): number => Math.round((n + Number.EPSILON) * 10) / 10;

/** Fecha calendario en Buenos Aires (YYYY-MM-DD). */
export function hoyArgentina(ahora: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Paso 3 (V30): por defecto, los últimos 30 días incluyendo hoy. */
export function rangoPorDefecto(ahora: Date): { desde: string; hasta: string } {
  const hasta = hoyArgentina(ahora);
  return { desde: sumarDias(hasta, -29), hasta };
}

/** A5: null si el rango es válido; si no, el mensaje literal del CU. */
export function validarRango(desde: string, hasta: string): string | null {
  return desde > hasta ? MENSAJE_RANGO_INVALIDO : null;
}

/** Días calendario del rango, ambos extremos incluidos. */
export function diasDelRango(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000) + 1;
}

/** A2: porcentaje con dos decimales, o null ("N/D") si el denominador es cero. */
export function porcentaje(parte: number, total: number): number | null {
  return total > 0 ? r2((parte / total) * 100) : null;
}

export type OrigenCosto = 'real' | 'estimado' | 'sin_dato';

/**
 * RN-36.2 / A3 / V32: costo de lo vendido de un producto.
 *  - real: costo promedio ponderado de los lotes recibidos × unidades.
 *  - estimado: sin lote, con margen referencial de la editorial → ventas × (1 − margen/100) (margen sobre venta).
 *  - sin_dato: ni lote ni margen referencial; queda fuera del cálculo de margen.
 */
export function costoDeVentas(p: { unidades: number; ventas: number; costoPromedio: number | null; margenReferencialPct: number | null }): { costo: number | null; origen: OrigenCosto } {
  if (p.costoPromedio !== null) return { costo: r2(p.costoPromedio * p.unidades), origen: 'real' };
  if (p.margenReferencialPct !== null) return { costo: r2(p.ventas * (1 - p.margenReferencialPct / 100)), origen: 'estimado' };
  return { costo: null, origen: 'sin_dato' };
}

/** Línea de venta por producto que llega del repositorio. */
export interface VentaProducto {
  productoId: string;
  titulo: string;
  sku: string | null;
  editorialId: string | null;
  editorial: string | null;
  propia: boolean;
  margenReferencialPct: number | null;
  unidades: number;
  /** Σ order_items.unit_price × quantity: lo efectivamente facturado, ya neto del descuento (RN-36.2). */
  ventas: number;
  descuentoVolumen: number;
  costoPromedio: number | null;
}

export interface MargenProducto extends VentaProducto {
  costo: number | null;
  origenCosto: OrigenCosto;
  margen: number | null;
  margenPct: number | null;
}

export interface MargenEditorial {
  editorialId: string | null;
  editorial: string;
  propia: boolean;
  unidades: number;
  ventas: number;
  costo: number;
  margen: number;
  margenPct: number | null;
  margenReferencialPct: number | null;
  /** Diferencia en puntos porcentuales entre el margen real y el referencial (paso 4). */
  desvioPp: number | null;
  conEstimados: boolean;
  conSinDato: boolean;
}

export function margenPorProducto(v: VentaProducto): MargenProducto {
  const { costo, origen } = costoDeVentas(v);
  const margen = costo === null ? null : r2(v.ventas - costo);
  return { ...v, costo, origenCosto: origen, margen, margenPct: margen === null ? null : porcentaje(margen, v.ventas) };
}

/** Paso 4, sección 3 / RN-36.4: misma fórmula para marca propia y aliadas. Ordenado por ventas. */
export function margenPorEditorial(productos: MargenProducto[]): MargenEditorial[] {
  const grupos = new Map<string, MargenEditorial & { ventasConCosto: number }>();
  for (const p of productos) {
    const clave = p.editorialId ?? '—';
    const g =
      grupos.get(clave) ??
      { editorialId: p.editorialId, editorial: p.editorial ?? 'Sin editorial', propia: p.propia, unidades: 0, ventas: 0, costo: 0, margen: 0, margenPct: null, margenReferencialPct: p.margenReferencialPct, desvioPp: null, conEstimados: false, conSinDato: false, ventasConCosto: 0 };
    g.unidades += p.unidades;
    g.ventas = r2(g.ventas + p.ventas);
    if (p.costo !== null && p.margen !== null) {
      g.costo = r2(g.costo + p.costo);
      g.margen = r2(g.margen + p.margen);
      g.ventasConCosto = r2(g.ventasConCosto + p.ventas);
    }
    if (p.origenCosto === 'estimado') g.conEstimados = true;
    if (p.origenCosto === 'sin_dato') g.conSinDato = true;
    grupos.set(clave, g);
  }
  return [...grupos.values()]
    .map(({ ventasConCosto, ...g }) => {
      const margenPct = porcentaje(g.margen, ventasConCosto);
      return { ...g, margenPct, desvioPp: margenPct !== null && g.margenReferencialPct !== null ? r2(margenPct - g.margenReferencialPct) : null };
    })
    .sort((a, b) => b.ventas - a.ventas);
}

/** Sección 2: margen bruto total sobre lo que tiene costo (real o estimado). */
export function margenTotal(productos: MargenProducto[]): { monto: number; pct: number | null; estimados: number; sinDato: number } {
  let margen = 0;
  let ventas = 0;
  for (const p of productos) {
    if (p.margen === null) continue;
    margen += p.margen;
    ventas += p.ventas;
  }
  return {
    monto: r2(margen),
    pct: porcentaje(margen, ventas),
    estimados: productos.filter((p) => p.origenCosto === 'estimado').length,
    sinDato: productos.filter((p) => p.origenCosto === 'sin_dato').length,
  };
}

/** V31: alerta si el stock está en cero o por debajo del umbral. */
export function stockCritico(stock: number, umbral: number): boolean {
  return stock <= 0 || stock < umbral;
}

/** V34: días de cobertura = stock ÷ venta diaria promedio del período; null si no hubo ventas. */
export function diasDeCobertura(stock: number, vendidasEnPeriodo: number, diasPeriodo: number): number | null {
  if (vendidasEnPeriodo <= 0 || diasPeriodo <= 0) return null;
  return r1(Math.max(0, stock) / (vendidasEnPeriodo / diasPeriodo));
}

/** A4: neutraliza inyección de fórmulas en celdas de texto de la planilla. */
export function celdaSegura(texto: string): string {
  return /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
}

/** A4: nombre del archivo exportado. */
export function nombreArchivoMetricas(desde: string, hasta: string, formato: 'xlsx' | 'csv'): string {
  return `Acalud_Metricas_Comerciales_${desde}_a_${hasta}.${formato}`;
}
