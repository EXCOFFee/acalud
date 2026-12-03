import {
  CorreoSinCuenta,
  EstadoMiembroNoPermite,
  InvitacionNoEncontrada,
  InvitacionNoPendiente,
  MiembroNoEncontrado,
  MiembroRevocado,
  MiembroYaEnPlantel,
  PlantelNoVisible,
  RevocacionConPrestamosAbiertos,
  SoloEncargadoGestionaPlantel,
  UltimoEncargadoActivo,
} from '../domain/errores';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type { EstadoMiembro, Miembro, RolMiembro } from '../domain/ports/plantel.repository';

/** Vista de un miembro para la grilla del plantel (CU-21 paso 3). */
export interface MiembroDto {
  miembro_id: string;
  nombre: string | null;
  email: string;
  rol: RolMiembro;
  estado: EstadoMiembro;
  tiene_cuenta: boolean;
  invitado_en: string;
  ingreso_en: string | null;
}

export function aDto(m: Miembro): MiembroDto {
  return {
    miembro_id: m.id,
    nombre: m.nombre,
    email: m.email,
    rol: m.rol,
    estado: m.estado,
    tiene_cuenta: m.usuarioId !== null,
    invitado_en: m.invitadoEn.toISOString(),
    ingreso_en: m.ingresoEn ? m.ingresoEn.toISOString() : null,
  };
}

/**
 * CU-21 paso 2 / A1 + precondiciones: institución activa y caller encargado activo.
 * No miembro (o institución inexistente/inactiva) → 404; miembro sin ese rol → 403 (A1).
 */
export async function autorizarEncargado(
  repos: ReposInstitucional,
  institucionId: string,
  usuarioId: string,
  /** Error del A1 de cada CU (cada uno tiene su propio mensaje literal). */
  sinPermiso: () => Error = () => new SoloEncargadoGestionaPlantel(),
): Promise<{ nombreInstitucion: string; miembroCaller: Miembro }> {
  const institucion = await repos.plantel.institucionActiva(institucionId);
  if (institucion === null) throw new PlantelNoVisible();
  const propia = await repos.plantel.membresiaDe(institucionId, usuarioId);
  if (propia === null) throw new PlantelNoVisible();
  if (propia.rol !== 'encargado' || propia.estado !== 'active') throw sinPermiso();
  return { nombreInstitucion: institucion.nombre, miembroCaller: propia };
}

/** CU-21 paso 3: grilla del plantel con filtro por estado y búsqueda por nombre/correo. */
export class VerPlantel {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: {
    institucionId: string;
    usuarioId: string;
    estado?: EstadoMiembro | undefined;
    texto?: string | undefined;
  }): Promise<{ miembros: MiembroDto[] }> {
    return this.uow.transaccion(async (repos) => {
      await autorizarEncargado(repos, input.institucionId, input.usuarioId);
      const miembros = await repos.plantel.listar(input.institucionId, {
        estado: input.estado,
        texto: input.texto?.trim() || undefined,
      });
      return { miembros: miembros.map(aDto) };
    });
  }
}

/**
 * CU-21 pasos 4–11 + A2 + A4. Con cuenta: membresía 'invited' + correo + notificación interna.
 * Sin cuenta (A2): pide confirmación; si el Encargado confirma, la invitación queda guardada a ese
 * correo (decisión V8) y se le manda el acceso a registrarse (CU-01).
 */
export class InvitarMiembro {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: {
    institucionId: string;
    usuarioId: string;
    email: string;
    rol: RolMiembro;
    invitarSinCuenta: boolean;
  }): Promise<{ miembro: MiembroDto }> {
    const email = input.email.trim().toLowerCase();
    return this.uow.transaccion(async (repos) => {
      const { nombreInstitucion } = await autorizarEncargado(repos, input.institucionId, input.usuarioId);

      const cuenta = await repos.plantel.buscarCuentaPorEmail(email);
      // A4: ¿ya figura? (por cuenta, o por invitación pendiente a ese correo).
      const existente = cuenta
        ? await repos.plantel.membresiaDe(input.institucionId, cuenta.id)
        : await repos.plantel.buscarPendientePorEmail(input.institucionId, email);
      if (existente) {
        if (existente.estado === 'revoked') throw new MiembroRevocado();
        throw new MiembroYaEnPlantel(existente.estado);
      }
      if (cuenta === null && !input.invitarSinCuenta) throw new CorreoSinCuenta(); // A2

      const miembroId = await repos.plantel.crearInvitacion({
        institucionId: input.institucionId,
        usuarioId: cuenta?.id ?? null,
        email,
        rol: input.rol,
      });

      await repos.auditoria.registrar({
        tipo: 'member_invited',
        modulo: 'b2b',
        sujetoTipo: 'institution_members',
        sujetoId: miembroId,
        actorId: input.usuarioId,
        datos: { rol: input.rol, tiene_cuenta: cuenta !== null },
      });

      await repos.outbox.encolar({
        tipo: cuenta ? 'invitacion_plantel' : 'invitacion_plantel_sin_cuenta',
        destinatario: email,
        payload: { institucion: nombreInstitucion, rol: input.rol, email },
      });
      if (cuenta) {
        // Paso 10: "una alerta visible al iniciar sesión en Acalud".
        await repos.notificaciones.crear({
          destinatarioId: cuenta.id,
          tipo: 'invitacion_plantel',
          titulo: 'Te invitaron a una ludoteca escolar',
          mensaje: `${nombreInstitucion} te invitó a sumarte a su ludoteca. Aceptá o rechazá la invitación.`,
          entidadTipo: 'institution_members',
          entidadId: miembroId,
        });
      }

      const creado = await repos.plantel.buscarMiembro(input.institucionId, miembroId);
      return { miembro: aDto(creado!) };
    });
  }
}

/** CU-21 A4 "Reenviar invitación": vuelve a mandar el correo de una invitación pendiente. */
export class ReenviarInvitacion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string; miembroId: string }): Promise<{ miembro: MiembroDto }> {
    return this.uow.transaccion(async (repos) => {
      const { nombreInstitucion } = await autorizarEncargado(repos, input.institucionId, input.usuarioId);
      const miembro = await repos.plantel.buscarMiembro(input.institucionId, input.miembroId, true);
      if (miembro === null) throw new MiembroNoEncontrado();
      if (miembro.estado !== 'invited') throw new InvitacionNoPendiente();

      await repos.plantel.renovarInvitacion(miembro.id);
      await repos.auditoria.registrar({
        tipo: 'member_invitation_resent',
        modulo: 'b2b',
        sujetoTipo: 'institution_members',
        sujetoId: miembro.id,
        actorId: input.usuarioId,
      });
      await repos.outbox.encolar({
        tipo: miembro.usuarioId ? 'invitacion_plantel' : 'invitacion_plantel_sin_cuenta',
        destinatario: miembro.email,
        payload: { institucion: nombreInstitucion, rol: miembro.rol, email: miembro.email },
      });

      const actualizado = await repos.plantel.buscarMiembro(input.institucionId, miembro.id);
      return { miembro: aDto(actualizado!) };
    });
  }
}

/**
 * CU-21 A5 · Revocar acceso. Sobre un miembro 'active' o 'invited'. Bloqueos: préstamos físicos
 * abiertos (RN-21.2) y último encargado activo (RN-21.3). Revocación lógica (RN-21.4): el
 * historial de préstamos y sesiones queda intacto; los permisos se pierden porque toda consulta
 * del Módulo B exige status = 'active'.
 */
export class RevocarMiembro {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string; miembroId: string }): Promise<{ miembro: MiembroDto }> {
    return this.uow.transaccion(async (repos) => {
      await autorizarEncargado(repos, input.institucionId, input.usuarioId);
      const encargados = await repos.plantel.bloquearEncargadosActivos(input.institucionId);
      const miembro = await repos.plantel.buscarMiembro(input.institucionId, input.miembroId, true);
      if (miembro === null) throw new MiembroNoEncontrado();
      if (miembro.estado === 'revoked') throw new EstadoMiembroNoPermite('Este miembro ya figura revocado.');

      const prestamos = await repos.plantel.contarPrestamosAbiertos(miembro.id);
      if (prestamos > 0) throw new RevocacionConPrestamosAbiertos(prestamos);
      if (miembro.rol === 'encargado' && miembro.estado === 'active') {
        if (encargados.filter((id) => id !== miembro.id).length === 0) throw new UltimoEncargadoActivo();
      }

      await repos.plantel.revocar(miembro.id);
      await repos.auditoria.registrar({
        tipo: 'member_revoked',
        modulo: 'b2b',
        sujetoTipo: 'institution_members',
        sujetoId: miembro.id,
        actorId: input.usuarioId,
        datos: { estado_anterior: miembro.estado },
      });
      const actualizado = await repos.plantel.buscarMiembro(input.institucionId, miembro.id);
      return { miembro: aDto(actualizado!) };
    });
  }
}

/** CU-21 A6 · Cambiar rol de un miembro activo (docente ↔ encargado), sin dejar la escuela sin encargado. */
export class CambiarRolMiembro {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: {
    institucionId: string;
    usuarioId: string;
    miembroId: string;
    rol: RolMiembro;
  }): Promise<{ miembro: MiembroDto }> {
    return this.uow.transaccion(async (repos) => {
      const { nombreInstitucion } = await autorizarEncargado(repos, input.institucionId, input.usuarioId);
      const encargados = await repos.plantel.bloquearEncargadosActivos(input.institucionId);
      const miembro = await repos.plantel.buscarMiembro(input.institucionId, input.miembroId, true);
      if (miembro === null) throw new MiembroNoEncontrado();
      if (miembro.estado !== 'active') {
        throw new EstadoMiembroNoPermite('Solo se puede cambiar el rol de un miembro activo.');
      }
      if (miembro.rol === input.rol) return { miembro: aDto(miembro) }; // sin cambios: idempotente

      if (miembro.rol === 'encargado' && input.rol === 'docente') {
        if (encargados.filter((id) => id !== miembro.id).length === 0) throw new UltimoEncargadoActivo();
      }

      await repos.plantel.cambiarRol(miembro.id, input.rol);
      await repos.auditoria.registrar({
        tipo: 'member_role_updated',
        modulo: 'b2b',
        sujetoTipo: 'institution_members',
        sujetoId: miembro.id,
        actorId: input.usuarioId,
        datos: { rol_anterior: miembro.rol, rol_nuevo: input.rol },
      });
      if (miembro.usuarioId) {
        // A6: "notifica al miembro".
        await repos.notificaciones.crear({
          destinatarioId: miembro.usuarioId,
          tipo: 'rol_plantel_actualizado',
          titulo: 'Cambió tu rol en la ludoteca',
          mensaje: `En ${nombreInstitucion} ahora tenés el rol ${input.rol === 'encargado' ? 'Encargado' : 'Docente'}.`,
          entidadTipo: 'institution_members',
          entidadId: miembro.id,
        });
      }
      const actualizado = await repos.plantel.buscarMiembro(input.institucionId, miembro.id);
      return { miembro: aDto(actualizado!) };
    });
  }
}

/**
 * CU-21 A7 · Rehabilitar un miembro revocado. Decisión V8: SIEMPRE vuelve a 'invited' (nueva
 * invited_at) para que el docente consienta; se le reenvía la invitación.
 */
export class RehabilitarMiembro {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: {
    institucionId: string;
    usuarioId: string;
    miembroId: string;
    rol: RolMiembro;
  }): Promise<{ miembro: MiembroDto }> {
    return this.uow.transaccion(async (repos) => {
      const { nombreInstitucion } = await autorizarEncargado(repos, input.institucionId, input.usuarioId);
      const miembro = await repos.plantel.buscarMiembro(input.institucionId, input.miembroId, true);
      if (miembro === null) throw new MiembroNoEncontrado();
      if (miembro.estado !== 'revoked') {
        throw new EstadoMiembroNoPermite('Solo se puede rehabilitar a un miembro revocado.');
      }

      await repos.plantel.rehabilitar(miembro.id, input.rol);
      await repos.auditoria.registrar({
        tipo: 'member_reactivated',
        modulo: 'b2b',
        sujetoTipo: 'institution_members',
        sujetoId: miembro.id,
        actorId: input.usuarioId,
        datos: { rol: input.rol },
      });
      await repos.outbox.encolar({
        tipo: miembro.usuarioId ? 'invitacion_plantel' : 'invitacion_plantel_sin_cuenta',
        destinatario: miembro.email,
        payload: { institucion: nombreInstitucion, rol: input.rol, email: miembro.email },
      });
      if (miembro.usuarioId) {
        await repos.notificaciones.crear({
          destinatarioId: miembro.usuarioId,
          tipo: 'invitacion_plantel',
          titulo: 'Te invitaron a una ludoteca escolar',
          mensaje: `${nombreInstitucion} te invitó a volver a su ludoteca. Aceptá o rechazá la invitación.`,
          entidadTipo: 'institution_members',
          entidadId: miembro.id,
        });
      }
      const actualizado = await repos.plantel.buscarMiembro(input.institucionId, miembro.id);
      return { miembro: aDto(actualizado!) };
    });
  }
}

// ── Lado del docente invitado (CU-21 A3) ──────────────────────────────────────

export interface InvitacionDto {
  miembro_id: string;
  institucion_id: string;
  institucion_nombre: string;
  rol: RolMiembro;
  invitado_en: string;
}

export interface UsuarioInvitado {
  id: string;
  email: string;
  /** Solo con el correo verificado se reclaman invitaciones hechas a ese correo (V8). */
  verificado: boolean;
}

/** A3: el docente ve sus invitaciones pendientes al iniciar sesión (sin perder otras escuelas). */
export class VerMisInvitaciones {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(usuario: UsuarioInvitado): Promise<{ invitaciones: InvitacionDto[] }> {
    return this.uow.transaccion(async (repos) => {
      const lista = await repos.plantel.listarInvitacionesDe(usuario.id, usuario.email, usuario.verificado);
      return {
        invitaciones: lista.map((i) => ({
          miembro_id: i.miembroId,
          institucion_id: i.institucionId,
          institucion_nombre: i.institucionNombre,
          rol: i.rol,
          invitado_en: i.invitadoEn.toISOString(),
        })),
      };
    });
  }
}

/** A3 · Aceptar: pasa a 'active' con joined_at y habilita la ludoteca (CU-22). */
export class AceptarInvitacion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(usuario: UsuarioInvitado, miembroId: string): Promise<{ institucion_id: string }> {
    return this.uow.transaccion(async (repos) => {
      const inv = await repos.plantel.buscarInvitacionDe(miembroId, usuario.id, usuario.email, usuario.verificado);
      if (inv === null) throw new InvitacionNoEncontrada();
      await repos.plantel.aceptar(inv.miembroId, usuario.id);
      await repos.auditoria.registrar({
        tipo: 'member_accepted',
        modulo: 'b2b',
        sujetoTipo: 'institution_members',
        sujetoId: inv.miembroId,
        actorId: usuario.id,
      });
      return { institucion_id: inv.institucionId };
    });
  }
}

/** A3 · Rechazar: queda 'revoked' (decisión V8 b) y se avisa a los encargados. */
export class RechazarInvitacion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(usuario: UsuarioInvitado, miembroId: string): Promise<void> {
    await this.uow.transaccion(async (repos) => {
      const inv = await repos.plantel.buscarInvitacionDe(miembroId, usuario.id, usuario.email, usuario.verificado);
      if (inv === null) throw new InvitacionNoEncontrada();
      await repos.plantel.rechazar(inv.miembroId, usuario.id);
      await repos.auditoria.registrar({
        tipo: 'member_invitation_declined',
        modulo: 'b2b',
        sujetoTipo: 'institution_members',
        sujetoId: inv.miembroId,
        actorId: usuario.id,
      });
      for (const encargado of await repos.plantel.usuariosEncargadosActivos(inv.institucionId)) {
        await repos.notificaciones.crear({
          destinatarioId: encargado,
          tipo: 'invitacion_plantel_rechazada',
          titulo: 'Rechazaron una invitación al plantel',
          mensaje: `${usuario.email} rechazó la invitación a la ludoteca de ${inv.institucionNombre}.`,
          entidadTipo: 'institution_members',
          entidadId: inv.miembroId,
        });
      }
    });
  }
}
