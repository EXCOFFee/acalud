import { OperacionDeTicketInvalida, TicketNoEncontrado } from '../domain/errores';
import type { DetalleTicket, FiltroTickets, FilaTicket, TicketBloqueado, TipoTicket } from '../domain/ports/admin-tickets.repository';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import { avisarEncargado } from './admin-suscripciones';
import { fechaAr } from './generar-pdf-presupuesto';

export const TIPOS: Record<TipoTicket, string> = {
  maintenance: 'mantenimiento',
  replacement: 'reposición',
  special_workshop: 'jornada especial',
  retrieval: 'recupero',
};

/** Ticket bloqueado, no cerrado y que no sea de recupero (A5 tiene su propio circuito). */
export async function ticketOperable(repos: ReposInstitucional, id: string): Promise<TicketBloqueado> {
  const t = await repos.adminTickets.bloquear(id);
  if (t === null) throw new TicketNoEncontrado();
  if (t.tipo === 'retrieval') throw new OperacionDeTicketInvalida('El recupero se gestiona en Recuperos y Cierres.');
  if (t.estado === 'closed') throw new OperacionDeTicketInvalida('El ticket está cerrado.');
  return t;
}

/** CU-34 paso 3 · Bandeja de tickets (por defecto sin los de recupero), con prioridad por estado. */
export class VerTicketsAdmin {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}
  async ejecutar(f: FiltroTickets): Promise<{ filas: FilaTicket[]; total: number }> {
    return this.uow.transaccion((repos) => repos.adminTickets.listar(f));
  }
}

export class VerTicketAdmin {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}
  async ejecutar(id: string): Promise<DetalleTicket> {
    const t = await this.uow.transaccion((repos) => repos.adminTickets.detalle(id));
    if (t === null) throw new TicketNoEncontrado();
    return t;
  }
}

/**
 * CU-34 A3 (open → scheduled) y A4 (fecha definitiva de la jornada) · Agenda o reprograma. En las
 * jornadas se avisa a la escuela (A4); el resto se notifica al resolver.
 */
export class AgendarTicket {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { ticketId: string; adminId: string; fecha: string }): Promise<void> {
    await this.uow.transaccion(async (repos) => {
      const t = await ticketOperable(repos, input.ticketId);
      if (t.estado !== 'open' && t.estado !== 'scheduled') throw new OperacionDeTicketInvalida('Solo se agenda un ticket abierto o ya agendado.');
      await repos.adminTickets.agendar(t.id, input.fecha);
      await repos.auditoria.registrar({
        tipo: 'service_ticket_scheduled',
        modulo: 'backoffice',
        sujetoTipo: 'service_tickets',
        sujetoId: t.id,
        actorId: input.adminId,
        datos: { tipo: t.tipo, fecha: input.fecha },
      });
      if (t.tipo === 'special_workshop') {
        await avisarEncargado(repos, t.suscripcionId, {
          tipo: 'ticket_actualizado',
          titulo: 'Jornada especial agendada',
          mensaje: `La jornada lúdica especial quedó agendada para el ${fechaAr(input.fecha)}.`,
          payload: { institucion: t.institucion, titulo: 'Jornada especial agendada', mensaje: `La jornada lúdica especial quedó agendada para el ${fechaAr(input.fecha)}.` },
        });
      }
    });
  }
}

/** CU-34 A3 · scheduled (u open) → in_progress. */
export class IniciarTicket {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { ticketId: string; adminId: string }): Promise<void> {
    await this.uow.transaccion(async (repos) => {
      const t = await ticketOperable(repos, input.ticketId);
      if (t.estado !== 'open' && t.estado !== 'scheduled') throw new OperacionDeTicketInvalida('El ticket ya está en curso o resuelto.');
      await repos.adminTickets.cambiarEstado(t.id, 'in_progress');
      await repos.auditoria.registrar({
        tipo: 'service_ticket_in_progress',
        modulo: 'backoffice',
        sujetoTipo: 'service_tickets',
        sujetoId: t.id,
        actorId: input.adminId,
        datos: { tipo: t.tipo },
      });
    });
  }
}

/**
 * CU-34 A3 / A4 · Resolver (resolved) o cerrar (closed) con las notas de resolución
 * (obligatorias). Audita service_ticket_resolved, o special_workshop_completed al cerrar una
 * jornada, y avisa a la escuela.
 */
export class ResolverTicket {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { ticketId: string; adminId: string; estado: 'resolved' | 'closed'; notas: string }): Promise<void> {
    await this.uow.transaccion(async (repos) => {
      const t = await ticketOperable(repos, input.ticketId);
      await repos.adminTickets.resolver(t.id, input.estado, input.notas);
      const jornadaCompleta = t.tipo === 'special_workshop' && input.estado === 'closed';
      await repos.auditoria.registrar({
        tipo: jornadaCompleta ? 'special_workshop_completed' : 'service_ticket_resolved',
        modulo: 'backoffice',
        sujetoTipo: 'service_tickets',
        sujetoId: t.id,
        actorId: input.adminId,
        datos: { tipo: t.tipo, estado: input.estado, notas: input.notas },
      });
      const titulo = jornadaCompleta ? 'Jornada especial realizada' : `Ticket de ${TIPOS[t.tipo]} ${input.estado === 'closed' ? 'cerrado' : 'resuelto'}`;
      await avisarEncargado(repos, t.suscripcionId, {
        tipo: 'ticket_actualizado',
        titulo,
        mensaje: input.notas,
        payload: { institucion: t.institucion, titulo, mensaje: input.notas },
      });
    });
  }
}
