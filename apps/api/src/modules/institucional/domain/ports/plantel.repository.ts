/**
 * CU-21 (v2) · Plantel docente institucional sobre `institution_members` (migración 0034).
 * Una fila por (institución, persona); la revocación es lógica (RN-21.4). Una invitación a un
 * correo sin cuenta guarda `usuarioId = null` hasta que la persona se registra (decisión V8).
 */
export type RolMiembro = 'encargado' | 'docente';
export type EstadoMiembro = 'invited' | 'active' | 'revoked';

export interface Miembro {
  id: string;
  institucionId: string;
  usuarioId: string | null;
  /** null mientras la invitación sea a un correo sin cuenta. */
  nombre: string | null;
  email: string;
  rol: RolMiembro;
  estado: EstadoMiembro;
  invitadoEn: Date;
  ingresoEn: Date | null;
}

export interface CuentaUsuario {
  id: string;
  email: string;
  nombre: string;
}

export interface FiltroPlantel {
  estado?: EstadoMiembro | undefined;
  /** Búsqueda por nombre o correo (CU-21 paso 3). */
  texto?: string | undefined;
}

export interface PlantelRepository {
  /** Nombre de la institución si está activa (precondición de CU-21); null si no. */
  institucionActiva(institucionId: string): Promise<{ nombre: string } | null>;
  /** Membresía del usuario en esa institución (cualquier estado); null si no es miembro. */
  membresiaDe(institucionId: string, usuarioId: string): Promise<Miembro | null>;
  listar(institucionId: string, filtro: FiltroPlantel): Promise<Miembro[]>;
  /** `bloquear` toma la fila con FOR UPDATE (cambios concurrentes sobre el mismo miembro). */
  buscarMiembro(institucionId: string, miembroId: string, bloquear?: boolean): Promise<Miembro | null>;
  /** Invitación vigente a un correo sin cuenta (V8); null si no hay. */
  buscarPendientePorEmail(institucionId: string, email: string): Promise<Miembro | null>;
  /** Cuenta activa con ese correo (CU-21 paso 8: "busca el correo en users"). */
  buscarCuentaPorEmail(email: string): Promise<CuentaUsuario | null>;
  crearInvitacion(datos: {
    institucionId: string;
    usuarioId: string | null;
    email: string;
    rol: RolMiembro;
  }): Promise<string>;
  /** Reenvío (CU-21 A4): renueva invited_at. */
  renovarInvitacion(miembroId: string): Promise<void>;
  /** RN-21.2: préstamos físicos abiertos (returned_at IS NULL) del miembro. */
  contarPrestamosAbiertos(miembroId: string): Promise<number>;
  /**
   * RN-21.3: bloquea (FOR UPDATE, en orden de id) y devuelve los ids de los encargados activos.
   * Se llama ANTES de bloquear al miembro afectado: siempre el mismo orden de bloqueo evita que
   * dos encargados que actúan a la vez se traben mutuamente (deadlock).
   */
  bloquearEncargadosActivos(institucionId: string): Promise<string[]>;
  revocar(miembroId: string): Promise<void>;
  cambiarRol(miembroId: string, rol: RolMiembro): Promise<void>;
  /** CU-21 A7 + decisión V8: vuelve a 'invited' (con nueva invited_at) para consentimiento. */
  rehabilitar(miembroId: string, rol: RolMiembro): Promise<void>;

  // ── Lado del docente invitado (CU-21 A3) ──
  /**
   * Invitaciones pendientes del usuario: las hechas a su cuenta y, si `incluirPorEmail` (correo
   * verificado), las hechas a su correo cuando todavía no tenía cuenta (decisión V8).
   */
  listarInvitacionesDe(usuarioId: string, email: string, incluirPorEmail: boolean): Promise<InvitacionRecibida[]>;
  /** Una invitación pendiente del usuario, bloqueada (FOR UPDATE); null si no es suya o no está pendiente. */
  buscarInvitacionDe(
    miembroId: string,
    usuarioId: string,
    email: string,
    incluirPorEmail: boolean,
  ): Promise<InvitacionRecibida | null>;
  /** A3 aceptar: 'active', joined_at = now() y user_id = el usuario (reclama las de V8). */
  aceptar(miembroId: string, usuarioId: string): Promise<void>;
  /** A3 rechazar: 'revoked' (decisión V8 b), user_id = el usuario. */
  rechazar(miembroId: string, usuarioId: string): Promise<void>;
  /** Usuarios encargados activos (A3: "notifica al Encargado" el rechazo). */
  usuariosEncargadosActivos(institucionId: string): Promise<string[]>;
}

export interface InvitacionRecibida {
  miembroId: string;
  institucionId: string;
  institucionNombre: string;
  rol: RolMiembro;
  invitadoEn: Date;
}
