import type { EstadoTicket, JuegoLudoteca, PrestamoAbierto, SolicitudServicio } from '@/lib/api';

/**
 * RFM-10 (V101) · Resumen operativo del Encargado en el inicio de la APK. Se arma con rutas que ya
 * existen (catálogo, préstamos, servicios y dashboard): sin endpoint nuevo y sin gráficos, porque
 * el dashboard completo es solo web (CU-28).
 */

export interface ConteoEjemplares {
  disponibles: number;
  prestados: number;
  fuera_de_servicio: number;
}

export function contarEjemplares(juegos: readonly Pick<JuegoLudoteca, 'disponibles' | 'prestados' | 'no_disponibles'>[]): ConteoEjemplares {
  return juegos.reduce<ConteoEjemplares>(
    (acc, j) => ({
      disponibles: acc.disponibles + j.disponibles,
      prestados: acc.prestados + j.prestados,
      fuera_de_servicio: acc.fuera_de_servicio + j.no_disponibles,
    }),
    { disponibles: 0, prestados: 0, fuera_de_servicio: 0 },
  );
}

/** Los préstamos abiertos que hace más tiempo salieron: son los primeros a reclamar. */
export function prestamosMasAntiguos<T extends Pick<PrestamoAbierto, 'desde'>>(prestamos: readonly T[], cantidad: number): T[] {
  return [...prestamos].sort((a, b) => Date.parse(a.desde) - Date.parse(b.desde)).slice(0, cantidad);
}

const ABIERTOS: readonly EstadoTicket[] = ['open', 'scheduled', 'in_progress'];

export function solicitudesAbiertas(solicitudes: readonly Pick<SolicitudServicio, 'estado'>[]): number {
  return solicitudes.filter((s) => ABIERTOS.includes(s.estado)).length;
}

/** Días enteros transcurridos (nunca negativo, por si el reloj del teléfono atrasa). */
export function diasDesde(fecha: string, ahora: number = Date.now()): number {
  return Math.max(0, Math.floor((ahora - Date.parse(fecha)) / 86_400_000));
}

export function textoAntiguedad(dias: number): string {
  if (dias === 0) return 'hoy';
  if (dias === 1) return 'hace 1 día';
  return `hace ${dias} días`;
}
