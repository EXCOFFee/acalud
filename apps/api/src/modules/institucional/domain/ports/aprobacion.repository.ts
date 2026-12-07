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

export type MetodoPagoB2B = 'transfer' | 'purchase_order' | 'mercado_pago';

/** Cotización bloqueada (FOR UPDATE) para aprobarla (paso 9 / RNF-03). */
export interface CotizacionBloqueada {
  institucionId: string;
  numero: number;
  estado: 'requested' | 'sent' | 'approved' | 'rejected' | 'expired';
  /** AAAA-MM-DD. */
  validaHasta: string | null;
  /** ¿La vigencia ya pasó (fecha de hoy en Argentina)? */
  vencida: boolean;
  precio: number | null;
  ciclo: CicloFacturacion;
  /** RN-18.2: ¿ya originó una suscripción? */
  tieneSuscripcion: boolean;
}

export interface AprobacionRepository {
  bloquear(cotizacionId: string): Promise<CotizacionBloqueada | null>;
  /**
   * Paso 10: cotización → approved, suscripción pending_payment (precio y ciclo de la cotización)
   * y primer pago. El período es provisorio (hoy → +1 mes/año): CU-34 lo fija al activar.
   */
  aprobar(datos: {
    cotizacionId: string;
    institucionId: string;
    ciclo: CicloFacturacion;
    precio: number;
    metodo: MetodoPagoB2B;
    comprobante: string | null;
    pagoAprobado: boolean;
  }): Promise<{ suscripcionId: string; pagoId: string }>;
  /** A6 (RNF-04): ¿este aviso de Mercado Pago ya se procesó? */
  avisoMpProcesado(paymentId: string): Promise<boolean>;
  /** A6: registra el aviso final (idempotencia + trazabilidad, migración 0039). */
  registrarAvisoMp(aviso: {
    paymentId: string;
    cotizacionId: string;
    estadoMp: 'approved' | 'rejected';
    monto: number;
    resultado: 'approved' | 'rejected' | 'amount_mismatch' | 'not_approvable';
    pagoId: string | null;
  }): Promise<void>;
  /** A3: sent → rejected por decisión de la institución (no se crea suscripción). */
  rechazar(cotizacionId: string): Promise<void>;
  /** A2: las 'sent' de la institución con vigencia anterior a hoy (Argentina) pasan a 'expired'. Devuelve cuántas. */
  vencerPresupuestos(institucionId: string): Promise<number>;
  /** V1: TODAS las 'sent' con vigencia anterior a hoy (Argentina) pasan a 'expired'. Devuelve las que cambiaron. */
  vencerTodos(): Promise<{ id: string; institucionId: string; numero: number }[]>;
  /** Paso 1: presupuestos enviados y vigentes, esperando la aprobación del Encargado. */
  porAprobar(institucionId: string): Promise<PresupuestoPorAprobar[]>;
}
