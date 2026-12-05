import {
  CupoJornadasAgotado,
  EjemplarFueraDeEstanteria,
  EjemplarPrestadoNoAdmiteTicket,
  PlantelNoVisible,
  ServicioSinSuscripcionActiva,
  SoloEncargadoSolicitaServicio,
  SolicitudInvalida,
  TicketActivoExistente,
} from '../domain/errores';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type { CupoJornadas, EjemplarParaServicio, TicketDeEscuela } from '../domain/ports/solicitudes-servicio.repository';
import type { EstadoSuscripcion } from '../domain/ports/suscripcion.repository';
import { condicionTrasTicket, type SolicitudEntrada, validarSolicitud } from '../domain/solicitud-servicio';
import { autorizarEncargado } from './plantel';

const hoyAr = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const TIPOS: Record<string, string> = { maintenance: 'mantenimiento', replacement: 'reposición', special_workshop: 'jornada especial' };

/** CU-19 paso 2 / A1 (rol). */
const autorizar = (repos: ReposInstitucional, institucionId: string, usuarioId: string) =>
  autorizarEncargado(repos, institucionId, usuarioId, () => new SoloEncargadoSolicitaServicio());

export interface FormularioSolicitud {
  /** A1: null si la escuela no tiene suscripción. */
  estadoSuscripcion: EstadoSuscripcion | null;
  habilitado: boolean;
  ejemplares: EjemplarParaServicio[];
  cupo: CupoJornadas | null;
}

/** CU-19 pasos 1–5 (A1, A2) · Tipos, ejemplares de la suscripción y cupo de jornadas. */
export class VerFormularioSolicitud {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<FormularioSolicitud> {
    return this.uow.transaccion(async (repos) => {
      await autorizar(repos, input.institucionId, input.usuarioId);
      const s = await repos.ludoteca.suscripcion(input.institucionId);
      if (s === null || s.estado !== 'active') return { estadoSuscripcion: s?.estado ?? null, habilitado: false, ejemplares: [], cupo: null };
      return {
        estadoSuscripcion: s.estado,
        habilitado: true,
        ejemplares: await repos.solicitudesServicio.ejemplares(s.id),
        cupo: await repos.solicitudesServicio.cupo(s.id),
      };
    });
  }
}

/** CU-19 pasos 7–12 (A1–A7) · "Enviar Solicitud". */
export class CrearSolicitudServicio {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: SolicitudEntrada & { institucionId: string; usuarioId: string; confirmarFueraDeCupo: boolean }): Promise<{ numero: number }> {
    const errores = validarSolicitud(input, hoyAr()); // paso 8 / A6
    if (errores.length > 0) throw new SolicitudInvalida(errores);
    return this.uow.transaccion(async (repos) => {
      const { miembroCaller, nombreInstitucion } = await autorizar(repos, input.institucionId, input.usuarioId);
      const s = await repos.ludoteca.suscripcion(input.institucionId);
      if (s === null || s.estado !== 'active') throw new ServicioSinSuscripcionActiva(s?.estado ?? null); // A1
      const r = repos.solicitudesServicio;
      let descripcion = input.descripcion.trim();
      let fueraDeCupo = false;
      let ejemplar: { id: string; codigo: string; titulo: string } | null = null;

      if (input.tipo === 'special_workshop') {
        // A2 / A5: cupo del período vigente; fuera de cupo solo con la confirmación del Encargado.
        const c = await r.cupo(s.id);
        if (c.usadas >= c.incluidas) {
          if (!input.confirmarFueraDeCupo) throw new CupoJornadasAgotado();
          fueraDeCupo = true;
          descripcion = `[Solicitud fuera de cupo] ${descripcion}`;
        }
      } else {
        // Paso 9: pertenencia, estantería y sin ticket activo, con el ejemplar bloqueado (RNF-03).
        const e = await r.bloquearEjemplar(input.ejemplarId!);
        if (e === null || e.suscripcionId !== s.id) throw new PlantelNoVisible();
        if (e.ubicacion === 'on_loan') throw new EjemplarPrestadoNoAdmiteTicket(); // A3
        if (e.ubicacion !== 'assigned_to_school') throw new EjemplarFueraDeEstanteria();
        const activo = await r.ticketActivo(e.id);
        if (activo !== null) throw new TicketActivoExistente(activo.numero, activo.estado); // A4
        ejemplar = { id: e.id, codigo: e.codigo, titulo: e.titulo };
        // Paso 10 / RN-04 / RN-19.2: la condición empeora (bloquea préstamos si queda dañado); la
        // ubicación sigue en la escuela hasta que Acalud la retire (CU-34).
        const nueva = condicionTrasTicket(input.tipo, input.severidad, e.condicion);
        if (nueva !== e.condicion) await r.cambiarCondicion(e.id, nueva);
      }

      const t = await r.crear({
        suscripcionId: s.id,
        miembroId: miembroCaller.id,
        ejemplarId: ejemplar?.id ?? null,
        tipo: input.tipo,
        descripcion,
        fecha: input.fecha,
        fueraDeCupo,
      });
      if (t === null) {
        // Otro Encargado abrió un ticket sobre el mismo ejemplar al mismo tiempo (índice único).
        const activo = await r.ticketActivo(ejemplar!.id);
        throw new TicketActivoExistente(activo?.numero ?? 0, activo?.estado ?? 'open');
      }
      await repos.auditoria.registrar({
        tipo: 'service_ticket_created',
        modulo: 'b2b',
        sujetoTipo: 'service_tickets',
        sujetoId: t.id,
        actorId: input.usuarioId,
        datos: { numero: t.numero, tipo: input.tipo, ejemplar_id: ejemplar?.id ?? null, fuera_de_cupo: fueraDeCupo },
      });
      // Paso 11: aviso a Acalud (CU-34) y acuse al Encargado con el número.
      const que = ejemplar ? `${TIPOS[input.tipo]} de ${ejemplar.titulo} (${ejemplar.codigo})` : `${TIPOS[input.tipo]}${fueraDeCupo ? ' fuera de cupo' : ''}`;
      for (const admin of await repos.cotizaciones.administradores()) {
        await repos.notificaciones.crear({
          destinatarioId: admin,
          tipo: 'service_ticket_created',
          titulo: `Solicitud #${t.numero}: ${TIPOS[input.tipo]}`,
          mensaje: `${nombreInstitucion} pidió ${que}.`,
          entidadTipo: 'service_tickets',
          entidadId: t.id,
        });
      }
      await repos.outbox.encolar({
        tipo: 'ticket_solicitado',
        destinatario: miembroCaller.email,
        payload: { numero: t.numero, institucion: nombreInstitucion, tipo: TIPOS[input.tipo], detalle: que },
      });
      return { numero: t.numero };
    });
  }
}

/** CU-19 paso 12 / A4 · Tickets de la escuela. */
export class VerSolicitudesServicio {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<TicketDeEscuela[]> {
    return this.uow.transaccion(async (repos) => {
      await autorizar(repos, input.institucionId, input.usuarioId);
      return repos.solicitudesServicio.ticketsDeEscuela(input.institucionId);
    });
  }
}
