import type { EstadoSuscripcion, FiltroMetricas, VentaProducto } from '../metricas';

export interface ResumenOrdenes {
  /** Órdenes con ingreso efectivo (RN-36.1) en el período. */
  ordenes: number;
  totalConEnvio: number;
  envio: number;
  /** RN-36.1: se muestran aparte, nunca como ingreso. */
  pendientes: number;
  canceladas: number;
}

export interface ProductoStockBajo {
  productoId: string;
  titulo: string;
  sku: string | null;
  editorial: string | null;
  stock: number;
  ultimoCosto: number | null;
  vendidasEnPeriodo: number;
}

export interface SuscripcionAlerta {
  id: string;
  numeroPresupuesto: number | null;
  institucion: string;
  estado: EstadoSuscripcion;
  proximoVencimiento: string | null;
  precio: number;
  ciclo: 'monthly' | 'annual';
}

export interface ResumenCartera {
  porEstado: Partial<Record<EstadoSuscripcion, number>>;
  cobradoPeriodo: number;
  cobradoAcumulado: number;
  recurrenteMensual: number;
  cotizacionesEmitidas: number;
  cotizacionesAprobadas: number;
  alertas: SuscripcionAlerta[];
}

export interface ResumenFlota {
  porUbicacion: Record<string, number>;
  porCondicion: Record<string, number>;
  copiasActivas: number;
  inversion: number;
  ticketsAbiertos: number;
  cargosRecupero: number;
}

/** Lecturas agregadas del tablero (CU-36). */
export interface MetricasRepository {
  ventasPorProducto(f: FiltroMetricas): Promise<VentaProducto[]>;
  resumenOrdenes(f: FiltroMetricas): Promise<ResumenOrdenes>;
  stockBajo(f: FiltroMetricas): Promise<ProductoStockBajo[]>;
  cartera(f: FiltroMetricas, hoy: string): Promise<ResumenCartera>;
  flota(f: FiltroMetricas): Promise<ResumenFlota>;
  /** A4: nombres legibles de la editorial y el juego filtrados, para la hoja Resumen. */
  nombres(f: FiltroMetricas): Promise<{ editorial: string | null; producto: string | null }>;
}

export interface UnidadDeTrabajoMetricas {
  /** Transacción de SOLO LECTURA con tope de tiempo por consulta (A6). */
  lectura<T>(fn: (repo: MetricasRepository) => Promise<T>): Promise<T>;
  /** A4 / RNF-06: registra commercial_report_exported en audit_log (módulo backoffice). */
  auditarExportacion(e: { actorId: string; formato: 'xlsx' | 'csv'; filtros: Record<string, unknown> }): Promise<void>;
}

export const UOW_METRICAS = Symbol('UOW_METRICAS');
