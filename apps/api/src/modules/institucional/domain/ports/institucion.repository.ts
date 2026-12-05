import type {
  AsignacionRepository,
  NotificacionesInstitucional,
  OutboxInstitucional,
} from './asignacion.repository';
import type { DocentesRepository } from './docentes.repository';
import type { InventarioRepository } from './inventario.repository';

/** Domicilio de la institución, estructurado como lo guarda `institutions` (CU-23 p13). */
export interface DomicilioInstitucion {
  calle: string;
  numero: string;
  localidad: string;
  provincia: string;
  codigoPostal: string;
}

/** CU-16 paso 3 (v2): tipo de gestión del establecimiento. */
export type TipoGestion = 'estatal' | 'privada';

export interface DatosNuevaInstitucion {
  nombreLegal: string;
  /** Solo dígitos (normalizado). */
  identificadorTributario: string;
  emailInstitucional: string;
  domicilio: DomicilioInstitucion;
  tipoGestion: TipoGestion;
  /** Ids de `levels` ya validados como B2B; el primero se copia a la columna v1 `level_id`. */
  nivelesIds: string[];
  telefono: string | null;
  /** RN-16.3: Cooperadora Escolar o razón social administrativa. */
  entidadFacturacion: string | null;
}

export interface MembresiaPropia {
  institucionId: string;
  esEncargado: boolean;
}

/**
 * CU-24 (precarga de checkout institucional, A10/RN-002/RNF-004) y RN-007 (facturación a nombre
 * de la institución). `domicilio` es null si la institución no lo tiene cargado (las 5 columnas
 * de `institutions` son nullable — A10 es alcanzable de verdad).
 */
export interface DatosFacturacionEnvio {
  nombreLegal: string;
  identificadorTributario: string;
  domicilio: DomicilioInstitucion | null;
}

export interface InstitucionRepository {
  /** ¿Tiene el usuario alguna membresía vigente? (historial de sesiones v1). */
  estaVinculado(usuarioId: string): Promise<boolean>;
  /** RN-08: resuelve el nivel en `levels` solo si está habilitado para B2B; null si no. */
  buscarNivelPorNombre(nombre: string): Promise<string | null>;
  crear(datos: DatosNuevaInstitucion): Promise<string>;
  /** CU-16 paso 8: niveles de la institución en `institution_levels` (trigger RN-08). */
  asociarNiveles(institucionId: string, nivelesIds: string[]): Promise<void>;
  /** CU-16 paso 8: vincula al usuario como encargado activo; devuelve el id de la membresía. */
  vincularEncargado(institucionId: string, usuarioId: string): Promise<string>;
  /** Decisión V9: plantilla base del cuestionario del PI (versión 1, sin campos extra). */
  crearPlantillaPiBase(institucionId: string, miembroId: string): Promise<void>;
  /**
   * A qué institución pertenece el usuario (frontend: sin esto no hay forma de volver a encontrar
   * `institucion_id`). Con varias membresías (RN-16.2) devuelve la más reciente, hasta que exista
   * el selector de contexto (CU-02 paso 10). null si no está vinculado a ninguna.
   */
  buscarPropia(usuarioId: string): Promise<MembresiaPropia | null>;
  /** CU-32 paso 12: nombre de la institución para el encabezado/nombre del archivo exportado. */
  buscarNombre(institucionId: string): Promise<string | null>;
  /** CU-24: domicilio + razón social/CUIT para precargar el checkout institucional. */
  buscarDatosFacturacionEnvio(institucionId: string): Promise<DatosFacturacionEnvio | null>;
}

/** Auditoría propia del BC (RNF-011). Cada contexto declara la suya: ADR-002. */
export interface AuditoriaInstitucional {
  registrar(evento: {
    tipo: string;
    sujetoId: string;
    /** null cuando no actúa una persona (ej.: el webhook de Mercado Pago, CU-18 A6). */
    actorId: string | null;
    /** Entidad apuntada por `sujetoId`. La institución es el caso corriente del BC. */
    sujetoTipo?: string;
    /** v2 (audit_logs.module, migración 0032): módulo de origen del evento. */
    modulo?: 'auth' | 'b2c' | 'b2b' | 'backoffice';
    datos?: Record<string, unknown>;
  }): Promise<void>;
}

import type { PlantelRepository } from './plantel.repository';
import type { CotizacionesRepository } from './cotizaciones.repository';
import type { PresupuestosRepository } from './presupuestos.repository';
import type { AprobacionRepository } from './aprobacion.repository';
import type { SuscripcionRepository } from './suscripcion.repository';
import type { AdminSuscripcionesRepository } from './admin-suscripciones.repository';
import type { AdminTicketsRepository } from './admin-tickets.repository';
import type { AdminRecuperosRepository } from './admin-recuperos.repository';
import type { LudotecaRepository } from './ludoteca.repository';
import type { PrestamosRepository } from './prestamos.repository';
import type { CuestionarioPiRepository } from './cuestionario-pi.repository';
import type { SesionesAulicasRepository } from './sesiones-aulicas.repository';
import type { DashboardPiRepository } from './dashboard-pi.repository';
import type { SolicitudesServicioRepository } from './solicitudes-servicio.repository';
import type { CancelacionRepository } from './cancelacion.repository';

export interface ReposInstitucional {
  instituciones: InstitucionRepository;
  inventario: InventarioRepository;
  asignaciones: AsignacionRepository;
  docentes: DocentesRepository;
  notificaciones: NotificacionesInstitucional;
  outbox: OutboxInstitucional;
  auditoria: AuditoriaInstitucional;
  plantel: PlantelRepository;
  cotizaciones: CotizacionesRepository;
  presupuestos: PresupuestosRepository;
  aprobacion: AprobacionRepository;
  suscripcion: SuscripcionRepository;
  adminSuscripciones: AdminSuscripcionesRepository;
  adminTickets: AdminTicketsRepository;
  adminRecuperos: AdminRecuperosRepository;
  ludoteca: LudotecaRepository;
  prestamos: PrestamosRepository;
  cuestionarioPi: CuestionarioPiRepository;
  sesionesAulicas: SesionesAulicasRepository;
  dashboardPi: DashboardPiRepository;
  solicitudesServicio: SolicitudesServicioRepository;
  cancelacion: CancelacionRepository;
}

/** Unit of Work de este bounded context: commit total o rollback total (ADR-002). */
export interface UnidadDeTrabajoInstitucional {
  transaccion<T>(fn: (repos: ReposInstitucional) => Promise<T>): Promise<T>;
}

export const UOW_INSTITUCIONAL = Symbol('UnidadDeTrabajoInstitucional');
