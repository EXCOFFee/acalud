import type { EstadoSuscripcion } from './suscripcion.repository';

/** CU-22 (v2) · Catálogo y disponibilidad de la ludoteca escolar (Docente y Encargado). */
export interface MembresiaEscuela {
  id: string;
  nombre: string;
  rol: 'encargado' | 'docente';
}

export interface FiltroCatalogoLudoteca {
  q: string | null;
  nivelId: string | null;
  materiaId: string | null;
  habilidadId: string | null;
  /** Duración estimada máxima (minutos). */
  duracionMax: number | null;
  /** Cantidad de jugadores que tiene que admitir el juego. */
  jugadores: number | null;
  soloDisponibles: boolean;
}

/** Paso 3: disponibilidad física calculada en el momento (RN-04). */
export interface Disponibilidad {
  /** assigned_to_school y ni damaged ni retired. */
  disponibles: number;
  /** on_loan. */
  prestados: number;
  /** damaged / retired o pending_retrieval. */
  noDisponibles: number;
  total: number;
  /** Alguno de los disponibles tiene un faltante menor (incomplete). */
  algunoIncompleto: boolean;
}

export interface JuegoLudoteca extends Disponibilidad {
  productoId: string;
  titulo: string;
  editorial: string | null;
  imagenUrl: string | null;
  niveles: string[];
  materias: string[];
  habilidades: string[];
  duracion: number | null;
  edadMin: number | null;
  edadMax: number | null;
  jugadoresMin: number | null;
  jugadoresMax: number | null;
}

export interface FichaLudoteca extends JuegoLudoteca {
  descripcion: string | null;
  resumenPedagogico: string | null;
  notasContinuidad: string | null;
  tutorialUrl: string | null;
}

/** RN-22.2: el detalle por ejemplar solo lo ve el Encargado. */
export interface EjemplarLudoteca {
  id: string;
  codigo: string;
  ubicacion: string;
  condicion: string;
  /** Si está prestado (physical_loans abierto). */
  prestamo: { docente: string | null; curso: string; desde: Date } | null;
  ticketsAbiertos: { tipo: string; estado: string }[];
}

/** CU-22 A7 (V97): un ejemplar leído por su asset_code (escaneo QR / Code 128 o ingreso manual). */
export interface EjemplarEscaneado {
  id: string;
  codigo: string;
  productoId: string;
  titulo: string;
  ubicacion: string;
  condicion: string;
  /** Préstamo abierto (physical_loans sin devolver), si lo hay. */
  prestamo: { id: string; docenteMiembroId: string; docente: string | null; curso: string; desde: Date } | null;
  ticketsAbiertos: { tipo: string; estado: string }[];
}

export interface LudotecaRepository {
  /** A5: escuelas donde el usuario tiene membresía activa (cualquier rol). */
  membresiasActivas(usuarioId: string): Promise<MembresiaEscuela[]>;
  /** Paso 2: la suscripción más reciente de la institución (null si nunca tuvo). */
  suscripcion(institucionId: string): Promise<{ id: string; estado: EstadoSuscripcion } | null>;
  /** Paso 3: juegos con ejemplares vinculados a la suscripción, sin datos comerciales (RN-01). */
  catalogo(suscripcionId: string, f: FiltroCatalogoLudoteca): Promise<JuegoLudoteca[]>;
  /** Paso 5: opciones de filtro presentes en esta ludoteca. */
  opcionesDeFiltro(suscripcionId: string): Promise<{ niveles: Opcion[]; materias: Opcion[]; habilidades: Opcion[] }>;
  /** A2: ejemplares vinculados a la suscripción (0 = envío inicial en preparación). */
  cantidadEjemplares(suscripcionId: string): Promise<number>;
  ficha(suscripcionId: string, productoId: string): Promise<FichaLudoteca | null>;
  ejemplares(suscripcionId: string, productoId: string): Promise<EjemplarLudoteca[]>;
  /** A7: el ejemplar de ESTA suscripción con ese código (sin distinguir mayúsculas); null si no es de la escuela. */
  ejemplarPorCodigo(suscripcionId: string, codigo: string): Promise<EjemplarEscaneado | null>;
  /** Paso 7 (docente): ¿tiene un préstamo abierto de ese juego? (acceso a CU-26). */
  tienePrestamoActivo(suscripcionId: string, miembroId: string, productoId: string): Promise<boolean>;
}

export interface Opcion {
  id: string;
  nombre: string;
}
