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

/** Suscripción bloqueada (FOR UPDATE) para operar sobre ella (paso 8). */
export interface SuscripcionParaOperar {
  id: string;
  estado: EstadoSuscripcion;
  ciclo: CicloFacturacion;
  quoteId: string;
  numeroPresupuesto: number;
  institucion: string;
  proximoVencimiento: string | null;
}

export interface EjemplarBloqueado {
  id: string;
  codigo: string;
  productoId: string;
  titulo: string;
  ubicacion: string;
  condicion: string;
  suscripcionId: string | null;
}

export interface AdminSuscripcionesRepository {
  listar(f: FiltroSuscripciones): Promise<{ filas: FilaSuscripcion[]; total: number }>;
  ficha(id: string): Promise<FichaSuscripcion | null>;
  /** Visor seguro (RNF-02): ruta del comprobante de un pago de esa suscripción. */
  comprobante(suscripcionId: string, pagoId: string): Promise<{ ruta: string | null } | null>;

  // ── Escritura (pasos 8–10, A2, A6) ──
  bloquear(id: string): Promise<SuscripcionParaOperar | null>;
  /** Paso 8: el pago vigente más antiguo (pending_review o approved), bloqueado. */
  bloquearPagoInicial(suscripcionId: string): Promise<{ id: string; estado: EstadoPago } | null>;
  /** Un pago de la suscripción, bloqueado. */
  bloquearPago(suscripcionId: string, pagoId: string): Promise<{ id: string; estado: EstadoPago; periodoFin: string } | null>;
  /** RNF-03: bloquea los ejemplares pedidos (en orden de id) y devuelve los que existen. */
  bloquearEjemplares(ids: string[]): Promise<EjemplarBloqueado[]>;
  /** RN-34.2: lo pactado por juego en la cotización. */
  composicion(quoteId: string): Promise<{ productoId: string; titulo: string; cantidad: number }[]>;
  /** A2: ejemplares en depósito e intactos por juego. */
  disponiblesPorJuego(productoIds: string[]): Promise<Map<string, number>>;
  /** Hoy en Argentina (AAAA-MM-DD). */
  hoy(): Promise<string>;
  /** Paso 9: pago aprobado con el período real (inicio → próximo vencimiento). */
  aprobarPagoInicial(pagoId: string, inicio: string, fin: string): Promise<void>;
  asignarEjemplares(suscripcionId: string, ids: string[]): Promise<void>;
  /** Paso 9: active + start_date + next_billing_date (+1 mes/año). Devuelve el próximo vencimiento. */
  activar(suscripcionId: string, inicio: string): Promise<string>;
  /** A2 / A6: comprobante rechazado con motivo (ck_payment_rejection_reason). */
  rechazarPago(pagoId: string, motivo: string): Promise<void>;
  /** A6: comprobante de renovación aprobado (paid_at = ahora). */
  aprobarPago(pagoId: string): Promise<void>;
  /** A6: next_billing_date pasa al fin del período pagado (si es posterior) y el estado queda active. */
  renovar(suscripcionId: string, hasta: string): Promise<string>;
  /** A6: active → past_due. */
  pasarAMora(suscripcionId: string): Promise<void>;
  /** A la persona que pidió la cotización: usuario (alerta) y correo. */
  contactoEncargado(suscripcionId: string): Promise<{ usuarioId: string | null; email: string | null }>;
}
