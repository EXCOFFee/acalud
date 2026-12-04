/** CU-31 (v2) · Compras mayoristas e inventario segregado (Backoffice). */
export type EstadoCompra = 'ordered' | 'received' | 'cancelled';
export type CondicionCopia = 'intact' | 'incomplete' | 'damaged' | 'retired';
export type UbicacionCopia =
  | 'warehouse'
  | 'assigned_to_school'
  | 'on_loan'
  | 'in_maintenance'
  | 'pending_retrieval'
  | 'lost'
  | 'transferred_to_retail';

export interface FiltroCompras {
  editorialId: string | null;
  estado: EstadoCompra | null;
  /** AAAA-MM-DD, sobre purchase_date. */
  desde: string | null;
  hasta: string | null;
  pagina: number;
  tamanio: number;
}

export interface CompraFila {
  id: string;
  numero: number;
  editorial: string;
  fecha: string;
  factura: string | null;
  estado: EstadoCompra;
  total: number;
  unidades: number;
}

export interface CompraDetalle extends CompraFila {
  editorialId: string;
  marcaPropia: boolean;
  notas: string | null;
  registradaPor: string | null;
  items: {
    productoId: string;
    titulo: string;
    sku: string | null;
    cantidad: number;
    retail: number;
    comodato: number;
    costoUnitario: number;
    subtotal: number;
  }[];
  /** Paso 10: códigos patrimoniales generados al recibir (para las etiquetas). */
  codigos: { productoId: string; codigo: string }[];
}

/** Paso 3, pestaña "Resumen de Stock Segregado". */
export interface StockSegregado {
  productoId: string;
  titulo: string;
  sku: string | null;
  editorial: string | null;
  stockB2C: number;
  enDeposito: number;
  enEscuelas: number;
  enMantenimiento: number;
  retiroPendiente: number;
}

export interface FiltroFlota {
  /** Código patrimonial o título. */
  q: string | null;
  condicion: CondicionCopia | null;
  ubicacion: UbicacionCopia | null;
  pagina: number;
  tamanio: number;
}

export interface CopiaFila {
  id: string;
  codigo: string;
  productoId: string;
  titulo: string;
  condicion: CondicionCopia;
  ubicacion: UbicacionCopia;
  adquiridaEn: string;
  escuela: string | null;
  /** A5: nunca prestada (0 registros en physical_loans). */
  sinPrestamos: boolean;
}

export interface InventarioAdminRepository {
  listarCompras(f: FiltroCompras): Promise<{ filas: CompraFila[]; total: number }>;
  detalleCompra(id: string): Promise<CompraDetalle | null>;
  stockSegregado(f: { q: string | null; editorialId: string | null }): Promise<StockSegregado[]>;
  flota(f: FiltroFlota): Promise<{ filas: CopiaFila[]; total: number }>;
}
