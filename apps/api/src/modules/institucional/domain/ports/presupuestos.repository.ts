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

export interface PresupuestosRepository {
  listar(filtro: FiltroBandeja): Promise<{ filas: FilaBandeja[]; total: number }>;
  detalle(cotizacionId: string): Promise<DetalleCotizacion | null>;
}
