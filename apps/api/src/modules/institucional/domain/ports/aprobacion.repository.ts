import type { CicloFacturacion } from './cotizaciones.repository';

/** CU-18 (v2) · Aprobar Presupuesto y Registrar Pago B2B (lado Encargado). */
export interface PresupuestoPorAprobar {
  id: string;
  numero: number;
  emitidoEn: Date;
  /** AAAA-MM-DD. */
  validaHasta: string;
  precio: number;
  ciclo: CicloFacturacion;
}

/**
 * Datos para transferir (paso 6). Decisión del usuario (2026-12-03): salen de variables de
 * configuración; null si no están cargadas.
 */
export interface DatosTransferenciaAcalud {
  cbu: string | null;
  alias: string | null;
  cuit: string | null;
}

export interface AprobacionRepository {
  /** A2: las 'sent' de la institución con vigencia anterior a hoy (Argentina) pasan a 'expired'. Devuelve cuántas. */
  vencerPresupuestos(institucionId: string): Promise<number>;
  /** Paso 1: presupuestos enviados y vigentes, esperando la aprobación del Encargado. */
  porAprobar(institucionId: string): Promise<PresupuestoPorAprobar[]>;
}
