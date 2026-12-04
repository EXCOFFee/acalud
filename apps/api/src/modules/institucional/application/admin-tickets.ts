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

/** A3: solo los tickets de mantenimiento o reposición mueven ejemplares (siempre tienen uno, RN-19.1). */
async function ticketDeEjemplar(repos: ReposInstitucional, id: string): Promise<TicketBloqueado & { ejemplarId: string }> {
  const t = await ticketOperable(repos, id);
  if ((t.tipo !== 'maintenance' && t.tipo !== 'replacement') || t.ejemplarId === null) {
    throw new OperacionDeTicketInvalida('Solo los tickets de mantenimiento o reposición mueven ejemplares.');
  }
  return t as TicketBloqueado & { ejemplarId: string };
}

async function bloquearUno(repos: ReposInstitucional, id: string) {
  const [e] = await repos.adminSuscripciones.bloquearEjemplares([id]);
  if (e === undefined) throw new OperacionDeTicketInvalida('El ejemplar no existe.');
  return e;
}

/** CU-34 A3 · Retirar de la escuela el ejemplar averiado: current_subscription_id = NULL, in_maintenance. */
export class RetirarEjemplarAMantenimiento {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { ticketId: string; adminId: string }): Promise<{ codigo: string }> {
    return this.uow.transaccion(async (repos) => {
      const t = await ticketDeEjemplar(repos, input.ticketId);
      const e = await bloquearUno(repos, t.ejemplarId);
      if (e.ubicacion === 'on_loan') throw new OperacionDeTicketInvalida('El ejemplar está prestado a un docente: hay que esperar su devolución.');
      if (e.suscripcionId !== t.suscripcionId || e.ubicacion !== 'assigned_to_school') {
        throw new OperacionDeTicketInvalida('El ejemplar ya no está en la escuela.');
      }
      await repos.adminTickets.retirarAMantenimiento(e.id);
      await repos.auditoria.registrar({
        tipo: 'physical_copy_withdrawn_to_maintenance',
        modulo: 'backoffice',
        sujetoTipo: 'physical_copies',
        sujetoId: e.id,
        actorId: input.adminId,
        datos: { ticket: t.id, codigo: e.codigo, suscripcion: t.suscripcionId },
      });
      return { codigo: e.codigo };
    });
  }
}

/** CU-34 A3 · Asignar a la suscripción un ejemplar de reemplazo del mismo juego, en depósito e intacto. */
export class AsignarEjemplarDeReemplazo {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { ticketId: string; adminId: string; ejemplarId: string }): Promise<{ codigo: string }> {
    return this.uow.transaccion(async (repos) => {
      const t = await ticketDeEjemplar(repos, input.ticketId);
      const original = await bloquearUno(repos, t.ejemplarId);
      const reemplazo = await bloquearUno(repos, input.ejemplarId);
      if (reemplazo.productoId !== original.productoId) {
        throw new OperacionDeTicketInvalida(`El reemplazo tiene que ser del mismo juego (${original.titulo}).`);
      }
      if (reemplazo.ubicacion !== 'warehouse' || reemplazo.condicion !== 'intact' || reemplazo.suscripcionId !== null) {
        throw new OperacionDeTicketInvalida(`${reemplazo.codigo} ya no está disponible en depósito: elegí otro.`); // A7
      }
      await repos.adminSuscripciones.asignarEjemplares(t.suscripcionId, [reemplazo.id]);
      await repos.auditoria.registrar({
        tipo: 'physical_copy_replacement_assigned',
        modulo: 'backoffice',
        sujetoTipo: 'physical_copies',
        sujetoId: reemplazo.id,
        actorId: input.adminId,
        datos: { ticket: t.id, codigo: reemplazo.codigo, reemplaza_a: original.codigo, suscripcion: t.suscripcionId },
      });
      return { codigo: reemplazo.codigo };
    });
  }
}

/** CU-34 A3 · Reingresar a la escuela la copia original reparada (condition_status = intact). */
export class ReingresarEjemplarReparado {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { ticketId: string; adminId: string }): Promise<{ codigo: string }> {
    return this.uow.transaccion(async (repos) => {
      const t = await ticketDeEjemplar(repos, input.ticketId);
      const e = await bloquearUno(repos, t.ejemplarId);
      if (e.ubicacion !== 'in_maintenance' || e.suscripcionId !== null) {
        throw new OperacionDeTicketInvalida('Solo se reingresa un ejemplar que está en mantenimiento.');
      }
      if (e.condicion === 'retired') throw new OperacionDeTicketInvalida('El ejemplar está dado de baja.');
      await repos.adminTickets.reingresarReparado(e.id, t.suscripcionId);
      await repos.auditoria.registrar({
        tipo: 'physical_copy_returned_repaired',
        modulo: 'backoffice',
        sujetoTipo: 'physical_copies',
        sujetoId: e.id,
        actorId: input.adminId,
        datos: { ticket: t.id, codigo: e.codigo, suscripcion: t.suscripcionId },
      });
      return { codigo: e.codigo };
    });
  }
}
