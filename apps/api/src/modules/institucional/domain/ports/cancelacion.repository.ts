/** CU-20 (v2) · Solicitar Cancelación de Suscripción. */
import type { EstadoSuscripcion } from './suscripcion.repository';

export interface SuscripcionParaBaja {
  id: string;
  estado: EstadoSuscripcion;
  ciclo: 'monthly' | 'annual';
  proximoVencimiento: string | null;
  numeroPresupuesto: number;
}

export interface EjemplarARestituir {
  titulo: string;
  codigo: string;
  condicion: string;
}

export interface PrestamoPendiente {
  titulo: string;
  codigo: string;
  docente: string | null;
  desde: Date;
}

export interface RetiroVigente {
  numero: number;
  estado: string;
  fecha: string | null;
  total: number;
  verificados: number;
}

export interface CancelacionRepository {
  /** Paso 2: la suscripción más reciente de la escuela (null si no tiene). */
  suscripcion(institucionId: string): Promise<SuscripcionParaBaja | null>;
  /** Paso 8 (RNF-03): la misma, bloqueada (FOR UPDATE). */
  bloquear(suscripcionId: string): Promise<SuscripcionParaBaja>;
  /** Paso 4: ejemplares en comodato a restituir. */
  ejemplares(suscripcionId: string): Promise<EjemplarARestituir[]>;
  /** Paso 3 / A3: préstamos abiertos con docentes. */
  prestamosAbiertos(suscripcionId: string): Promise<PrestamoPendiente[]>;
  /** A2: ticket de retiro de la suscripción, si ya hay uno. */
  retiroVigente(suscripcionId: string): Promise<RetiroVigente | null>;
  /**
   * Paso 9: cancellation_requested + cancelled_at, ticket retrieval, una fila de acta por ejemplar
   * (RN-11) y todos los ejemplares a pending_retrieval (RN-04). Devuelve número y cantidad.
   */
  solicitarBaja(b: { suscripcionId: string; miembroId: string; descripcion: string; fecha: string }): Promise<{ ticketId: string; numero: number; ejemplares: number }>;
  /** A2 (pending_payment): cancela el alta pendiente, sin acta. */
  cancelarAlta(suscripcionId: string): Promise<void>;
}
