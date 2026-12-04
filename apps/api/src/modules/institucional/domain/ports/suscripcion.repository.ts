import type { CicloFacturacion } from './cotizaciones.repository';
import type { EstadoCotizacion } from './presupuestos.repository';

/** CU-37 (v2) · Ver Cotizaciones, Suscripción y Pagos B2B (Encargado). */
export type EstadoSuscripcion =
  | 'pending_payment'
  | 'active'
  | 'past_due'
  | 'cancellation_requested'
  | 'retrieving'
  | 'closed'
  | 'cancelled';
export type EstadoPago = 'pending_review' | 'approved' | 'rejected';

export interface EscuelaEncargada {
  id: string;
  nombre: string;
}

export interface SuscripcionVista {
  id: string;
  estado: EstadoSuscripcion;
  ciclo: CicloFacturacion;
  precio: number;
  /** AAAA-MM-DD; null hasta que CU-34 la active. */
  inicio: string | null;
  proximoVencimiento: string | null;
  /** RN-37.2: ¿ya hay un comprobante vigente (en revisión o aprobado) para el próximo período? */
  proximoPeriodoInformado: boolean;
}

export interface CotizacionVista {
  id: string;
  numero: number;
  solicitadaEn: Date;
  ciclo: CicloFacturacion;
  estado: EstadoCotizacion;
  validaHasta: string | null;
  precio: number | null;
  tienePdf: boolean;
}

export interface PagoVista {
  id: string;
  periodoInicio: string;
  periodoFin: string;
  importe: number;
  metodo: 'transfer' | 'purchase_order' | 'mercado_pago';
  estado: EstadoPago;
  /** N2 (CU-34): motivo del rechazo. */
  motivoRechazo: string | null;
  acreditadoEn: Date | null;
  tieneComprobante: boolean;
  /** A5: rechazado y sin otro comprobante vigente para el mismo período. */
  reemplazable: boolean;
}

export interface SuscripcionRepository {
  /** A7: escuelas donde el usuario es Encargado activo. */
  escuelasComoEncargado(usuarioId: string): Promise<EscuelaEncargada[]>;
  /** Bloque 1: la suscripción más reciente de la institución (null si nunca tuvo). */
  suscripcionActual(institucionId: string): Promise<SuscripcionVista | null>;
  /** Bloque 2: todas las cotizaciones de la institución, las más nuevas primero. */
  cotizaciones(institucionId: string): Promise<CotizacionVista[]>;
  /** Bloque 3: pagos de las suscripciones de la institución, por período descendente. */
  pagos(institucionId: string): Promise<PagoVista[]>;
  /** Visor seguro: ruta del comprobante, solo si el pago es de esa institución. */
  comprobante(institucionId: string, pagoId: string): Promise<{ ruta: string | null } | null>;
}
