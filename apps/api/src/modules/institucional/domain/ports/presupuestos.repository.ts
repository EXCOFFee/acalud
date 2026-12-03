import type { CicloFacturacion } from './cotizaciones.repository';

/** CU-33 (v2) · Lado Backoffice de las cotizaciones B2B: bandeja, editor y emisión del presupuesto. */
export type EstadoCotizacion = 'requested' | 'sent' | 'approved' | 'rejected' | 'expired';

export interface FiltroBandeja {
  estado: EstadoCotizacion | null;
  /** Texto libre sobre la razón social de la institución. */
  institucion: string | null;
  /** Fechas de solicitud (YYYY-MM-DD), inclusivas. */
  desde: string | null;
  hasta: string | null;
  pagina: number;
  tamanio: number;
}

export interface FilaBandeja {
  id: string;
  numero: number;
  institucion: string;
  estado: EstadoCotizacion;
  solicitadaEn: Date;
  ciclo: CicloFacturacion;
  juegos: number;
  precio: number | null;
  validaHasta: string | null;
}

export interface LineaPresupuesto {
  productoId: string;
  titulo: string;
  sku: string | null;
  cantidad: number;
  activo: boolean;
  /** Paso 5 / A2: copias en depósito e intactas (physical_copies). Informativo: RN-33.3, no reserva. */
  disponiblesDeposito: number;
  /** Paso 5: stock minorista como referencia de reasignación posible (CU-31). */
  stockMinorista: number;
}

export interface DetalleCotizacion {
  id: string;
  numero: number;
  estado: EstadoCotizacion;
  solicitadaEn: Date;
  /** Última emisión (updated_at): en 'sent' coincide con la fecha del PDF vigente (CU-18 paso 3). */
  actualizadaEn: Date;
  institucion: {
    id: string;
    razonSocial: string;
    cuit: string;
    tipoGestion: 'estatal' | 'privada' | null;
    niveles: string[];
    domicilio: string | null;
    email: string;
    entidadFacturacion: string | null;
  };
  encargado: { nombre: string | null; email: string | null };
  paqueteBase: {
    id: string;
    nombre: string;
    precioMensual: number;
    precioAnual: number;
    jornadasIncluidas: number;
  } | null;
  ciclo: CicloFacturacion;
  jornadas: number;
  precio: number | null;
  validaHasta: string | null;
  notas: string | null;
  tienePdf: boolean;
  items: LineaPresupuesto[];
}

/** Lo que el Administrador define al emitir (paso 6). */
export interface CondicionesPresupuesto {
  ciclo: CicloFacturacion;
  jornadas: number;
  precio: number;
  /** YYYY-MM-DD. */
  validaHasta: string;
  notas: string | null;
  items: { productoId: string; cantidad: number }[];
}

/** Disponibilidad de flota de un juego (A2): copias warehouse + intact. */
export interface DisponibilidadJuego {
  productoId: string;
  titulo: string;
  disponibles: number;
}

export interface PresupuestosRepository {
  listar(filtro: FiltroBandeja): Promise<{ filas: FilaBandeja[]; total: number }>;
  detalle(cotizacionId: string): Promise<DetalleCotizacion | null>;
  /** Paso 9 / RNF-03: bloquea la fila (FOR UPDATE) y devuelve su estado; null si no existe. */
  bloquear(cotizacionId: string): Promise<{ estado: EstadoCotizacion } | null>;
  /** Fecha de hoy en Argentina (YYYY-MM-DD), para validar la vigencia (A6). */
  hoy(): Promise<string>;
  /** A2: copias en depósito e intactas de cada juego pedido, con su título. */
  disponibilidad(productoIds: string[]): Promise<DisponibilidadJuego[]>;
  /** Paso 11: sincroniza ítems y actualiza la cabecera a 'sent' con el PDF ya almacenado. */
  guardarEmision(cotizacionId: string, condiciones: CondicionesPresupuesto, pdfPath: string): Promise<void>;
  /** Paso 12: usuario del Encargado solicitante (para la alerta interna). */
  usuarioEncargado(cotizacionId: string): Promise<string | null>;
  /** A4: requested → rejected con el motivo en admin_notes. */
  rechazar(cotizacionId: string, motivo: string): Promise<void>;
  /** A5: copia una vencida como nueva solicitud 'requested' (misma escuela, encargado, paquete, ciclo, jornadas e ítems). */
  duplicar(cotizacionId: string): Promise<{ id: string; numero: number }>;
  /** RNF-02: ruta del PDF en el bucket privado y a qué institución pertenece. null si la cotización no existe. */
  pdf(cotizacionId: string): Promise<{ institucionId: string; ruta: string | null; numero: number } | null>;
}
