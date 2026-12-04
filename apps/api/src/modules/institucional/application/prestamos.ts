import {
  DocenteSinAccesoActivo,
  EjemplarIncompleto,
  EjemplarNoDisponibleParaPrestamo,
  PrestamosSuspendidos,
  SoloEncargadoPresta,
} from '../domain/errores';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type { DocenteActivo, EjemplarPrestable, PrestamoAbierto } from '../domain/ports/prestamos.repository';
import type { EstadoSuscripcion } from '../domain/ports/suscripcion.repository';
import { autorizarEncargado } from './plantel';

/** RN-04 / A1: Encargado activo de esa escuela. */
export const autorizarGestionFisica = (repos: ReposInstitucional, institucionId: string, usuarioId: string) =>
  autorizarEncargado(repos, institucionId, usuarioId, () => new SoloEncargadoPresta());

export interface FormularioPrestamo {
  estadoSuscripcion: EstadoSuscripcion | null;
  prestamosHabilitados: boolean;
  ejemplares: EjemplarPrestable[];
  docentes: DocenteActivo[];
}

/** CU-23 pasos 1–3 (A1, A5) · Lo necesario para el formulario de salida física. */
export class VerFormularioPrestamo {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<FormularioPrestamo> {
    return this.uow.transaccion(async (repos) => {
      await autorizarGestionFisica(repos, input.institucionId, input.usuarioId);
      const s = await repos.ludoteca.suscripcion(input.institucionId);
      const habilitados = s?.estado === 'active';
      return {
        estadoSuscripcion: s?.estado ?? null,
        prestamosHabilitados: habilitados,
        ejemplares: habilitados ? await repos.prestamos.prestables(s.id) : [],
        docentes: habilitados ? await repos.prestamos.docentesActivos(input.institucionId) : [],
      };
    });
  }
}

export interface PrestamoRegistrado {
  prestamoId: string;
  titulo: string;
  codigo: string;
  docente: string;
  curso: string;
}

/**
 * CU-23 pasos 4–10 (A1–A4, RN-02, RN-04, RN-23.1) · Salida física de un ejemplar a un docente
 * activo: con el ejemplar bloqueado revalida suscripción activa, docente activo, ejemplar de la
 * suscripción en estantería y ni dañado ni retirado; el faltante menor pide confirmación (A2).
 * El trigger y el índice único de la base son la última barrera ante una carrera (A3). Audita
 * physical_loan_created y avisa al docente (habilita CU-26).
 */
export class RegistrarPrestamo {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: {
    institucionId: string;
    usuarioId: string;
    ejemplarId: string;
    docenteMiembroId: string;
    curso: string;
    confirmarIncompleto: boolean;
  }): Promise<PrestamoRegistrado> {
    return this.uow.transaccion(async (repos) => {
      const { miembroCaller: encargado, nombreInstitucion } = await autorizarGestionFisica(repos, input.institucionId, input.usuarioId);
      const s = await repos.ludoteca.suscripcion(input.institucionId);
      if (s === null || s.estado !== 'active') throw new PrestamosSuspendidos(s?.estado ?? null);

      const docente = await repos.plantel.buscarMiembro(input.institucionId, input.docenteMiembroId);
      if (docente === null || docente.estado !== 'active') throw new DocenteSinAccesoActivo(); // A4

      const e = await repos.prestamos.bloquearEjemplar(input.ejemplarId);
      if (e === null || e.suscripcionId !== s.id || e.ubicacion !== 'assigned_to_school' || ['damaged', 'retired'].includes(e.condicion)) {
        throw new EjemplarNoDisponibleParaPrestamo(); // A3 / RN-04
      }
      if (e.condicion === 'incomplete' && !input.confirmarIncompleto) throw new EjemplarIncompleto(e.ultimaNota); // A2

      const prestamoId = await repos.prestamos.registrar({
        suscripcionId: s.id,
        ejemplarId: e.id,
        docenteMiembroId: docente.id,
        encargadoMiembroId: encargado.id,
        curso: input.curso,
      });
      if (prestamoId === null) throw new EjemplarNoDisponibleParaPrestamo(); // A3: la base lo rechazó

      const nombreDocente = docente.nombre ?? docente.email;
      await repos.auditoria.registrar({
        tipo: 'physical_loan_created',
        modulo: 'b2b',
        sujetoTipo: 'physical_loans',
        sujetoId: prestamoId,
        actorId: input.usuarioId,
        datos: { codigo: e.codigo, docente: docente.id, curso: input.curso, incompleto: e.condicion === 'incomplete' },
      });
      if (docente.usuarioId !== null) {
        await repos.notificaciones.crear({
          destinatarioId: docente.usuarioId,
          tipo: 'prestamo_registrado',
          titulo: `Retiraste ${e.titulo}`,
          mensaje: `Préstamo de ${e.titulo} (${e.codigo}) para ${input.curso}. Después de usarlo, cargá la sesión áulica.`,
          entidadTipo: 'physical_loans',
          entidadId: prestamoId,
        });
      }
      await repos.outbox.encolar({
        tipo: 'prestamo_registrado',
        destinatario: docente.email,
        payload: { institucion: nombreInstitucion, titulo: e.titulo, codigo: e.codigo, curso: input.curso },
      });
      return { prestamoId, titulo: e.titulo, codigo: e.codigo, docente: nombreDocente, curso: input.curso };
    });
  }
}

/** CU-23 paso 10 / CU-24 paso 1 · Préstamos abiertos de la escuela (solo Encargado). */
export class VerPrestamosAbiertos {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<PrestamoAbierto[]> {
    return this.uow.transaccion(async (repos) => {
      await autorizarGestionFisica(repos, input.institucionId, input.usuarioId);
      const s = await repos.ludoteca.suscripcion(input.institucionId);
      return s === null ? [] : repos.prestamos.abiertos(s.id);
    });
  }
}
