import type { CicloFacturacion } from './cotizaciones.repository';
import type { EstadoPago, EstadoSuscripcion } from './suscripcion.repository';

/** CU-34 (v2) · Administrar Suscripciones, Tickets y Acta de Recupero (Backoffice). */
export interface FiltroSuscripciones {
  estado: EstadoSuscripcion | null;
  /** Texto libre sobre la razón social. */
  institucion: string | null;
  pagina: number;
  tamanio: number;
}

/** RNF-01: alerta priorizada de cada fila de la bandeja. */
export type AlertaSuscripcion = 'activar' | 'pago_por_revisar' | 'vence_pronto' | null;

export interface FilaSuscripcion {
  id: string;
  numeroPresupuesto: number;
  institucion: string;
  estado: EstadoSuscripcion;
  ciclo: CicloFacturacion;
  precio: number;
  inicio: string | null;
  proximoVencimiento: string | null;
  pagosPorRevisar: number;
  alerta: AlertaSuscripcion;
}

export interface PagoFicha {
  id: string;
  periodoInicio: string;
  periodoFin: string;
  importe: number;
  metodo: 'transfer' | 'purchase_order' | 'mercado_pago';
  estado: EstadoPago;
  motivoRechazo: string | null;
  acreditadoEn: Date | null;
  tieneComprobante: boolean;
}

export interface ItemFlota {
  productoId: string;
  titulo: string;
  sku: string | null;
  /** b2b_quote_items.quantity: lo pactado (RN-34.2). */
  cantidad: number;
  /** Paso 5: ejemplares en depósito e intactos, los más antiguos primero (FIFO). */
  disponibles: { id: string; codigo: string; adquiridaEn: string }[];
}

export interface FichaSuscripcion {
  id: string;
  numeroPresupuesto: number;
  estado: EstadoSuscripcion;
  ciclo: CicloFacturacion;
  precio: number;
  inicio: string | null;
  proximoVencimiento: string | null;
  jornadasIncluidas: number;
  institucion: { id: string; razonSocial: string; cuit: string; entidadFacturacion: string | null };
  pagos: PagoFicha[];
  /** Checklist de asignación (paso 5): solo tiene sentido en pending_payment. */
  items: ItemFlota[];
  /** Ejemplares hoy vinculados a la suscripción. */
  asignados: { id: string; codigo: string; titulo: string; ubicacion: string; condicion: string }[];
}

export interface AdminSuscripcionesRepository {
  listar(f: FiltroSuscripciones): Promise<{ filas: FilaSuscripcion[]; total: number }>;
  ficha(id: string): Promise<FichaSuscripcion | null>;
  /** Visor seguro (RNF-02): ruta del comprobante de un pago de esa suscripción. */
  comprobante(suscripcionId: string, pagoId: string): Promise<{ ruta: string | null } | null>;
}
