/** CU-17 (v2) · Solicitud de cotización de suscripción de ludoteca en comodato. */
export type CicloFacturacion = 'monthly' | 'annual';

export interface PaqueteOfrecido {
  id: string;
  nombre: string;
  descripcion: string;
  nivelNombre: string;
  /** Orientativas (RN-17.1). Nunca precios minoristas B2C (RN-01). */
  precioMensual: number;
  precioAnual: number;
  jornadasIncluidas: number;
  items: { productoId: string; titulo: string; cantidad: number }[];
}

/** Juego del catálogo curado para B2B: sin precio minorista ni stock B2C (RN-01). */
export interface JuegoCotizable {
  id: string;
  titulo: string;
  editorial: string | null;
  niveles: string[];
  imagenUrl: string | null;
}

export interface DatosAdministrativos {
  razonSocial: string;
  cuit: string;
  entidadFacturacion: string | null;
}

export interface SolicitudEnCurso {
  /** null si lo que hay en curso es una suscripción activa (no una cotización). */
  numero: number | null;
}

export interface CotizacionesRepository {
  nivelesDeInstitucion(institucionId: string): Promise<string[]>;
  paquetesCompatibles(institucionId: string): Promise<PaqueteOfrecido[]>;
  catalogoCompatible(institucionId: string): Promise<JuegoCotizable[]>;
  datosAdministrativos(institucionId: string): Promise<DatosAdministrativos>;
  /** A5: cotización requested/sent o suscripción activa. null si no hay nada en curso. */
  solicitudEnCurso(institucionId: string): Promise<SolicitudEnCurso | null>;
  /** Paso 4: paquete activo y de un nivel de la institución. */
  paqueteCompatible(institucionId: string, paqueteId: string): Promise<boolean>;
  /** A4: de los ids pedidos, los que existen pero están inactivos (títulos) y cuántos no existen. */
  revisarJuegos(ids: string[]): Promise<{ inactivos: string[]; inexistentes: number }>;
  crear(datos: {
    institucionId: string;
    miembroId: string;
    paqueteId: string | null;
    ciclo: CicloFacturacion;
    jornadas: number;
    items: { productoId: string; cantidad: number }[];
  }): Promise<{ id: string; numero: number }>;
  /** Usuarios administradores de Acalud a notificar (paso 10). */
  administradores(): Promise<string[]>;
}
