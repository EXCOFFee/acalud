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

export interface ItemCompra {
  productoId: string;
  cantidad: number;
  retail: number;
  comodato: number;
  costoUnitario: number;
}

export interface ItemParaRecibir {
  itemId: string;
  productoId: string;
  titulo: string;
  sku: string | null;
  retail: number;
  comodato: number;
}

export interface InventarioAdminRepository {
  listarCompras(f: FiltroCompras): Promise<{ filas: CompraFila[]; total: number }>;
  detalleCompra(id: string): Promise<CompraDetalle | null>;
  stockSegregado(f: { q: string | null; editorialId: string | null }): Promise<StockSegregado[]>;
  flota(f: FiltroFlota): Promise<{ filas: CopiaFila[]; total: number }>;

  // ── Escritura (pasos 8–9, A2, A3) ──
  editorial(id: string): Promise<{ nombre: string; activa: boolean; marcaPropia: boolean } | null>;
  /** Paso 8: de los ids pedidos, los que existen y a qué editorial pertenecen. */
  productos(ids: string[]): Promise<{ id: string; titulo: string; sku: string | null; editorialId: string | null }[]>;
  crearCompra(c: { editorialId: string; adminId: string; factura: string | null; fecha: string | null; notas: string | null }): Promise<{ id: string; numero: number }>;
  /** Reemplaza los ítems y recalcula total_cost en el servidor (suma de line_cost). */
  guardarItems(compraId: string, items: ItemCompra[]): Promise<void>;
  bloquearCompra(id: string): Promise<{ estado: EstadoCompra; numero: number; editorialId: string } | null>;
  itemsParaRecibir(compraId: string): Promise<ItemParaRecibir[]>;
  /** A2: ajusta la distribución B2C/comodato de un ítem pendiente (misma cantidad total). */
  ajustarDistribucion(compraId: string, productoId: string, retail: number, comodato: number): Promise<void>;
  marcarRecibida(compraId: string): Promise<void>;
  cancelar(compraId: string): Promise<void>;
  /** Paso 9 / RNF-03: bloquea las filas de los juegos (en orden de id, contra deadlocks con CU-12). */
  bloquearProductos(ids: string[]): Promise<void>;
  /** Suma stock B2C y deja el movimiento en el kardex (stock_movements). */
  sumarStock(productoId: string, cantidad: number, tipo: 'restock' | 'reallocation', referencia: string): Promise<void>;
  /** Paso 9: N ejemplares en depósito, intactos y sin suscripción, con asset_code ACA-[SKU]-[NNNN] correlativo. */
  generarCopias(c: { productoId: string; sku: string; itemId: string | null; cantidad: number }): Promise<string[]>;

  // ── A5: movimientos internos en depósito ──
  /** Juego ya bloqueado: título, SKU y stock B2C actual. */
  producto(id: string): Promise<{ titulo: string; sku: string | null; stock: number } | null>;
  /** Descuenta stock B2C con su movimiento de kardex (el llamador ya verificó RN-31.4). */
  restarStock(productoId: string, cantidad: number, referencia: string): Promise<void>;
  /** Ejemplar bloqueado (FOR UPDATE) con lo necesario para decidir si se puede mover o dar de baja. */
  bloquearCopia(id: string): Promise<{
    codigo: string;
    productoId: string;
    condicion: CondicionCopia;
    ubicacion: UbicacionCopia;
    conSuscripcion: boolean;
    prestamos: number;
  } | null>;
  /** Flota → B2C: el ejemplar sale de la flota (V4: transferred_to_retail + retired). */
  transferirARetail(copiaId: string): Promise<void>;
  /** Baja definitiva: condition_status = retired. */
  retirar(copiaId: string): Promise<void>;
}
