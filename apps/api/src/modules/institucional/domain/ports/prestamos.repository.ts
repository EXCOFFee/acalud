/** CU-23 / CU-24 (v2) · Préstamos físicos de la ludoteca escolar. */
export interface EjemplarPrestable {
  id: string;
  codigo: string;
  productoId: string;
  titulo: string;
  condicion: 'intact' | 'incomplete';
  /** A2: última nota de devolución registrada (CU-24), para el aviso de faltante menor. */
  ultimaNota: string | null;
}

export interface DocenteActivo {
  miembroId: string;
  nombre: string | null;
  email: string;
  rol: 'encargado' | 'docente';
}

export interface EjemplarParaPrestar {
  id: string;
  codigo: string;
  titulo: string;
  suscripcionId: string | null;
  ubicacion: string;
  condicion: string;
  ultimaNota: string | null;
}

export interface PrestamoAbierto {
  id: string;
  ejemplarId: string;
  codigo: string;
  titulo: string;
  docente: string | null;
  docenteMiembroId: string;
  curso: string;
  desde: Date;
}

export interface PrestamosRepository {
  /** Paso 3: ejemplares de la suscripción en estantería, intactos o incompletos. */
  prestables(suscripcionId: string): Promise<EjemplarPrestable[]>;
  /** Paso 3: miembros activos de la institución (docentes y encargados, A5). */
  docentesActivos(institucionId: string): Promise<DocenteActivo[]>;
  /** Paso 6 (RNF-03): el ejemplar bloqueado (FOR UPDATE). */
  bloquearEjemplar(id: string): Promise<EjemplarParaPrestar | null>;
  /**
   * Paso 7: préstamo + on_loan. Devuelve null si la base lo rechaza (trigger RN-04 o índice
   * único de préstamo abierto, RN-23.1): la última barrera ante una carrera (A3).
   */
  registrar(p: { suscripcionId: string; ejemplarId: string; docenteMiembroId: string; encargadoMiembroId: string; curso: string }): Promise<string | null>;
  /** CU-23 paso 10 / CU-24 paso 1: préstamos abiertos de la suscripción. */
  abiertos(suscripcionId: string): Promise<PrestamoAbierto[]>;
}
