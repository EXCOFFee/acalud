/** CU-26 (v2) · Carga de sesiones áulicas sobre préstamos físicos. */
import type { CampoSesion } from '../sesion-aulica';
import type { EstadoSuscripcion } from './suscripcion.repository';

export interface PrestamoDelDocente {
  id: string;
  titulo: string;
  codigo: string;
  curso: string;
  desde: Date;
  devueltoEn: Date | null;
  estadoSuscripcion: EstadoSuscripcion;
  sesiones: number;
}

export interface PrestamoParaSesion {
  id: string;
  institucionId: string;
  docenteMiembroId: string;
  suscripcionId: string;
  estadoSuscripcion: EstadoSuscripcion;
  productoId: string;
  /** Fecha del retiro (YYYY-MM-DD, Argentina). */
  retiro: string;
}

export interface PlantillaSesion {
  id: string;
  version: number;
  titulo: string;
  activa: boolean;
  campos: CampoSesion[];
}

export interface SesionesAulicasRepository {
  /** Paso 3: préstamos propios, abiertos o devueltos en los últimos 60 días, los abiertos primero. */
  prestamosDelDocente(miembroId: string): Promise<PrestamoDelDocente[]>;
  /** A1: ¿tiene algún préstamo (de cualquier fecha)? */
  tienePrestamos(miembroId: string): Promise<boolean>;
  /** Paso 3: plantilla activa con sus campos (null si la escuela no tiene ninguna). */
  plantillaActiva(institucionId: string): Promise<PlantillaSesion | null>;
  /** A2: crea la plantilla base 'Seguimiento Estándar Acalud' (v1, sin campos) si sigue sin haber ninguna. */
  crearPlantillaBase(institucionId: string, miembroId: string): Promise<void>;
  /** Paso 7 / A5: una plantilla de la escuela (activa o no) con sus campos. */
  plantillaDeInstitucion(plantillaId: string, institucionId: string): Promise<PlantillaSesion | null>;
  /** Paso 7 (RN-26.1): el préstamo con su suscripción. */
  prestamo(id: string): Promise<PrestamoParaSesion | null>;
  /** Idempotency-Key: la sesión ya creada con esa clave por ese docente. */
  porClave(miembroId: string, clave: string): Promise<{ id: string; plantillaId: string } | null>;
  /**
   * Paso 8: sesión + respuestas tipadas. Si la clave ya existía (reintento concurrente), no inserta
   * y devuelve null.
   */
  registrar(s: {
    suscripcionId: string;
    prestamoId: string;
    productoId: string;
    miembroId: string;
    plantillaId: string;
    fecha: string;
    curso: string;
    alumnos: number;
    duracion: number;
    satisfaccion: number;
    clave: string | null;
    respuestas: { campoId: string; valorNumero: number | null; valorTexto: string | null; valorBooleano: boolean | null; valorJson: string[] | null }[];
  }): Promise<string | null>;
}
