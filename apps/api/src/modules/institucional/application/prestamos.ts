import {
  DocenteSinAccesoActivo,
  ObservacionesDevolucionFaltantes,
  PlantelNoVisible,
  PrestamoYaDevuelto,
  SoloEncargadoRecibeDevoluciones,
  EjemplarIncompleto,
  EjemplarNoDisponibleParaPrestamo,
  PrestamosSuspendidos,
  SoloEncargadoPresta,
} from '../domain/errores';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type { DocenteActivo, EjemplarPrestable, FiltroPrestamos, PrestamoAbierto } from '../domain/ports/prestamos.repository';
import type { EstadoSuscripcion } from '../domain/ports/suscripcion.repository';
import { fechaAr } from './generar-pdf-presupuesto';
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

/** CU-24 A1 / RN-04: Encargado activo de esa escuela (mensaje de devoluciones). */
const autorizarDevoluciones = (repos: ReposInstitucional, institucionId: string, usuarioId: string) =>
  autorizarEncargado(repos, institucionId, usuarioId, () => new SoloEncargadoRecibeDevoluciones());

/** CU-23 paso 10 / CU-24 pasos 1–3 y A6 · Préstamos de la escuela (abiertos o historial), con sesiones cargadas. */
export class VerPrestamos {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string; filtro: FiltroPrestamos }): Promise<PrestamoAbierto[]> {
    return this.uow.transaccion(async (repos) => {
      await autorizarDevoluciones(repos, input.institucionId, input.usuarioId);
      return repos.prestamos.listar(input.institucionId, input.filtro);
    });
  }
}

export interface DevolucionRegistrada {
  titulo: string;
  codigo: string;
  ejemplarId: string;
  condicion: 'intact' | 'incomplete' | 'damaged';
  notas: string | null;
}

/**
 * CU-24 pasos 4–11 (A1–A4, RN-04, RN-24.1–RN-24.3) · Ingreso físico de un ejemplar: con préstamo y
 * ejemplar bloqueados, cierra el préstamo y devuelve la caja a la estantería con la condición
 * constatada (dañado → queda fuera de préstamo, RN-04). Habilitado aunque la suscripción esté en
 * mora o en baja (RN-24.3). La falta de sesiones nunca bloquea (RN-24.2): solo se puede avisar al
 * docente.
 */
export class RegistrarDevolucion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: {
    institucionId: string;
    usuarioId: string;
    prestamoId: string;
    condicion: 'intact' | 'incomplete' | 'damaged';
    notas: string | null;
    recordarSesion: boolean;
  }): Promise<DevolucionRegistrada> {
    // A4: con faltantes o daño, observaciones de al menos 10 caracteres.
    if (input.condicion !== 'intact' && (input.notas ?? '').trim().length < 10) throw new ObservacionesDevolucionFaltantes();
    return this.uow.transaccion(async (repos) => {
      const { nombreInstitucion } = await autorizarDevoluciones(repos, input.institucionId, input.usuarioId);
      const p = await repos.prestamos.bloquearPrestamo(input.prestamoId);
      if (p === null || p.institucionId !== input.institucionId) throw new PlantelNoVisible(); // RNF-02: de otra escuela, 404
      if (p.devueltoEn !== null) {
        throw new PrestamoYaDevuelto(fechaAr(p.devueltoEn.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }))); // A3
      }
      const notas = input.notas?.trim() || null;
      await repos.prestamos.devolver({ prestamoId: p.id, ejemplarId: p.ejemplarId, condicion: input.condicion, notas });
      await repos.auditoria.registrar({
        tipo: 'physical_loan_returned',
        modulo: 'b2b',
        sujetoTipo: 'physical_loans',
        sujetoId: p.id,
        actorId: input.usuarioId,
        datos: { codigo: p.codigo, condicion: input.condicion, notas, sesiones: p.sesiones },
      });
      // Paso 10: recordatorio amable para cargar la sesión del PI (solo si no tiene ninguna).
      if (input.recordarSesion && p.sesiones === 0) {
        const docente = await repos.plantel.buscarMiembro(input.institucionId, p.docenteMiembroId);
        if (docente !== null) {
          if (docente.usuarioId !== null) {
            await repos.notificaciones.crear({
              destinatarioId: docente.usuarioId,
              tipo: 'recordatorio_sesion',
              titulo: `Cargá la sesión de ${p.titulo}`,
              mensaje: `Devolviste ${p.titulo} (${p.codigo}). Contá cómo fue la clase para el Proyecto Institucional.`,
              entidadTipo: 'physical_loans',
              entidadId: p.id,
            });
          }
          await repos.outbox.encolar({
            tipo: 'recordatorio_sesion',
            destinatario: docente.email,
            payload: { institucion: nombreInstitucion, institucion_id: input.institucionId, titulo: p.titulo, codigo: p.codigo, prestamo: p.id },
          });
        }
      }
      return { titulo: p.titulo, codigo: p.codigo, ejemplarId: p.ejemplarId, condicion: input.condicion, notas };
    });
  }
}
