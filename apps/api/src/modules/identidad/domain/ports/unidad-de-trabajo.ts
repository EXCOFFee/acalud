import type { CuentaRepository, IntentosLoginRepository } from './cuenta.repository';
import type { PerfilPedagogicoRepository } from './perfil-pedagogico.repository';
import type { SesionRepository } from './sesion.repository';

export interface EmailEncolado {
  tipo: string;
  destinatario: string;
  payload: Record<string, unknown>;
}
export interface OutboxPort {
  // El adapter genera el `email_id` (idempotencia del worker, CU-E05).
  encolar(email: EmailEncolado): Promise<void>;
}

export interface EventoAuditoria {
  tipo: string;
  sujetoTipo: string;
  sujetoId: string; // audit_log.entity_id es NOT NULL: todo evento apunta a una entidad
  actorId?: string | null;
  datos?: Record<string, unknown>;
  ip?: string | null;
  /** Módulo de origen (audit_log.module): 'auth' para identidad (CU-01, RNF-06). */
  modulo?: 'auth' | 'b2c' | 'b2b' | 'backoffice';
}
export interface AuditoriaPort {
  registrar(evento: EventoAuditoria): Promise<void>;
  /** Cuántas veces se registró esa acción sobre esa entidad desde el instante dado (CU-06 A2: tope de fallos). */
  contarDesde(accion: string, sujetoId: string, desde: Date): Promise<number>;
}

export type TipoTokenDeUso = 'verificacion_email' | 'recuperacion_password' | 'cambio_email';

export interface TokenDeUsoNuevo {
  cuentaId: string;
  tipo: TipoTokenDeUso;
  tokenHash: string;
  expiraEn: Date;
  emailNuevo?: string | null;
}

export interface TokenVigente {
  id: string;
  cuentaId: string;
  /** Solo para tipo `cambio_email`: el correo nuevo asociado al testigo (CU-34). */
  emailNuevo: string | null;
}

/** Solicitud vigente de un tipo para una cuenta (CU-06 paso 2: mostrar el cambio pendiente). */
export interface TokenPendiente {
  id: string;
  emailNuevo: string | null;
  expiraEn: Date;
}

export interface TokenRepository {
  /** El token vigente (no usado, no vencido) de ese tipo para la cuenta, si lo hay. */
  pendienteDeCuenta(cuentaId: string, tipo: TipoTokenDeUso, ahora: Date): Promise<TokenPendiente | null>;
  crear(token: TokenDeUsoNuevo): Promise<void>;
  /** Busca un token no usado y no vencido por su hash y tipo (CU-E02). */
  buscarVigentePorHash(
    tokenHash: string,
    tipo: TipoTokenDeUso,
    ahora: Date,
    /** Bloquea la fila hasta el fin de la transacción (`FOR UPDATE`): evita el doble consumo concurrente. */
    bloquear?: boolean,
  ): Promise<TokenVigente | null>;
  marcarUsado(id: string): Promise<void>;
  /** Invalida los tokens vigentes de un tipo para una cuenta (CU-E01: al emitir uno nuevo). */
  invalidarVigentesPorCuenta(cuentaId: string, tipo: TipoTokenDeUso): Promise<void>;
}

/**
 * Repos de ESTE bounded context ligados a una transacción. La Unit of Work es por módulo
 * (ADR-002): un `ReposTransaccionales` compartido entre contextos obligaría a cada módulo a
 * conocer el interior del otro, que es exactamente lo que la regla de fronteras prohíbe.
 */
export interface ReposTransaccionales {
  cuentas: CuentaRepository;
  perfiles: PerfilPedagogicoRepository;
  sesiones: SesionRepository;
  tokens: TokenRepository;
  intentos: IntentosLoginRepository;
  outbox: OutboxPort;
  auditoria: AuditoriaPort;
}

export interface UnidadDeTrabajo {
  transaccion<T>(fn: (repos: ReposTransaccionales) => Promise<T>): Promise<T>;
}

export const UNIDAD_DE_TRABAJO = Symbol('UnidadDeTrabajo');
