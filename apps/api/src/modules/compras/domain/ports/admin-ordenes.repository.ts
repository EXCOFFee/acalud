import type { MedioPago } from '../orden-admin';
import type { EstadoPedido, ModalidadEnvio } from '../pedido';

export interface FiltroOrdenes {
  estado?: EstadoPedido | undefined;
  medio?: MedioPago | undefined;
  desde?: string | undefined;
  hasta?: string | undefined;
  /** Número de orden, nombre o correo del comprador. */
  q?: string | undefined;
  pagina: number;
  tamanio: number;
}

/** Paso 3 / RNF-01: contadores rápidos de la bandeja. */
export interface ContadoresOrdenes {
  pendientes: number;
  transferenciasPorRevisar: number;
  pagadas: number;
  enPreparacion: number;
  despachadas: number;
  enRevision: number;
}

export interface OrdenFila {
  id: string;
  numero: string;
  fecha: Date;
  comprador: string;
  email: string;
  medio: MedioPago;
  total: number;
  estado: EstadoPedido;
  tieneComprobante: boolean;
}

export interface LineaOrden {
  sku: string | null;
  titulo: string;
  cantidad: number;
  precioUnitario: number;
  descuentoPct: number;
}

export interface EventoOrden {
  accion: string;
  fecha: Date;
  actor: string | null;
  datos: Record<string, unknown>;
}

export interface OrdenDetalle {
  id: string;
  numero: string;
  fecha: Date;
  estado: EstadoPedido;
  comprador: { nombre: string; email: string };
  entrega: { calle: string | null; numero: string | null; localidad: string | null; provincia: string | null; codigoPostal: string | null; servicio: ModalidadEnvio };
  lineas: LineaOrden[];
  envio: number;
  total: number;
  pago: { medio: MedioPago; idExterno: string | null; tieneComprobante: boolean };
  tracking: string | null;
  historial: EventoOrden[];
}

/** Orden bloqueada (FOR UPDATE) para una transición. */
export interface OrdenBloqueada {
  id: string;
  numero: string;
  estado: EstadoPedido;
  medio: MedioPago;
  email: string;
  tracking: string | null;
  creada: Date;
  tieneComprobante: boolean;
}

/** V1: orden `pending` que puede haber vencido (el plazo exacto lo decide el dominio). */
export interface OrdenCandidataAVencer {
  id: string;
  medio: MedioPago;
  creada: Date;
  tieneComprobante: boolean;
}

export interface AdminOrdenesRepository {
  /** V1: órdenes B2C `pending` que ya superaron el plazo mínimo de su medio de pago, las más viejas primero. */
  candidatasAVencer(ahora: Date, limite: number): Promise<OrdenCandidataAVencer[]>;
  contadores(): Promise<ContadoresOrdenes>;
  listar(f: FiltroOrdenes): Promise<{ datos: OrdenFila[]; total: number }>;
  detalle(ordenId: string): Promise<OrdenDetalle | null>;
  comprobante(ordenId: string): Promise<string | null>;
  bloquear(ordenId: string): Promise<OrdenBloqueada | null>;
  /** RN-32.1: guard por estado de origen; false si ya no estaba en `desde`. */
  transicionar(ordenId: string, desde: EstadoPedido, hacia: EstadoPedido, tracking?: string): Promise<boolean>;
  corregirTracking(ordenId: string, tracking: string): Promise<void>;
  /** V24: unidades netas que el kardex registró como vendidas para la orden, por producto. */
  vendidoSegunKardex(ordenId: string): Promise<{ productoId: string; cantidad: number }[]>;
  /** RN-32.4 / V25: suma al stock B2C con movimiento `sale_reversal` (productos bloqueados en orden de id). */
  restituir(items: { productoId: string; cantidad: number }[], ordenId: string): Promise<void>;
  auditar(e: { accion: string; ordenId: string; actorId: string; antes: Record<string, unknown>; despues: Record<string, unknown> }): Promise<void>;
}
