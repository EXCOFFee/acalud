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
  /** CU-24 paso 3: sesiones del PI cargadas para este préstamo (game_sessions). */
  sesiones: number;
  /** Historial (CU-24): cuándo y cómo volvió. */
  devueltoEn: Date | null;
  condicionDevolucion: 'intact' | 'incomplete' | 'damaged' | null;
  notasDevolucion: string | null;
}

/** CU-24 paso 3 / A6: abiertos o historial, por docente o por juego/código. */
export interface FiltroPrestamos {
  estado: 'abiertos' | 'cerrados';
  docenteMiembroId: string | null;
  q: string | null;
}

export interface PrestamoBloqueado {
  id: string;
  institucionId: string;
  ejemplarId: string;
  codigo: string;
  titulo: string;
  docenteMiembroId: string;
  devueltoEn: Date | null;
  sesiones: number;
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
  /** CU-23 paso 10 / CU-24 pasos 1–3 y A6: préstamos de la institución, abiertos o cerrados. */
  listar(institucionId: string, f: FiltroPrestamos): Promise<PrestamoAbierto[]>;
  /** CU-24 paso 8 (RNF-03): el préstamo bloqueado (FOR UPDATE). */
  bloquearPrestamo(id: string): Promise<PrestamoBloqueado | null>;
  /** CU-24 paso 9: cierra el préstamo y el ejemplar vuelve a la estantería con la condición constatada. */
  devolver(d: { prestamoId: string; ejemplarId: string; condicion: 'intact' | 'incomplete' | 'damaged'; notas: string | null }): Promise<void>;
}
