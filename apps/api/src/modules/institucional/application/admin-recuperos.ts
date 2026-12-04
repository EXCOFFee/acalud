import { ActaIncompleta, OperacionDeTicketInvalida, TicketNoEncontrado } from '../domain/errores';
import type { CondicionRecibida, DetalleRecupero, FilaRecupero } from '../domain/ports/admin-recuperos.repository';
import type { EstadoTicket } from '../domain/ports/admin-tickets.repository';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import { avisarEncargado } from './admin-suscripciones';
import { fechaAr } from './generar-pdf-presupuesto';

/** Ticket de recupero bloqueado y abierto. */
async function recuperoAbierto(repos: ReposInstitucional, ticketId: string) {
  const t = await repos.adminTickets.bloquear(ticketId);
  if (t === null || t.tipo !== 'retrieval') throw new TicketNoEncontrado();
  if (t.estado === 'closed') throw new OperacionDeTicketInvalida('El acta ya está cerrada.');
  return t;
}

/** CU-34 paso 3 · Bandeja de recuperos con el avance de conciliación del acta (RNF-01). */
export class VerRecuperos {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}
  async ejecutar(f: { estado: EstadoTicket | null; pagina: number; tamanio: number }): Promise<{ filas: FilaRecupero[]; total: number }> {
    return this.uow.transaccion((repos) => repos.adminRecuperos.listar(f));
  }
}

export class VerRecupero {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}
  async ejecutar(ticketId: string): Promise<DetalleRecupero> {
    const d = await this.uow.transaccion((repos) => repos.adminRecuperos.detalle(ticketId));
    if (d === null) throw new TicketNoEncontrado();
    return d;
  }
}

/**
 * CU-34 A5 (coordinación) · Fecha logística del retiro: ticket in_progress y suscripción
 * cancellation_requested → retrieving. Avisa a la escuela.
 */
export class CoordinarRetiro {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { ticketId: string; adminId: string; fecha: string }): Promise<void> {
    await this.uow.transaccion(async (repos) => {
      const t = await recuperoAbierto(repos, input.ticketId);
      const s = await repos.adminSuscripciones.bloquear(t.suscripcionId);
      if (s === null || (s.estado !== 'cancellation_requested' && s.estado !== 'retrieving')) {
        throw new OperacionDeTicketInvalida('El retiro se coordina sobre una suscripción con la baja solicitada.');
      }
      await repos.adminRecuperos.coordinar(t.id, s.id, input.fecha);
      await repos.auditoria.registrar({
        tipo: 'retrieval_scheduled',
        modulo: 'backoffice',
        sujetoTipo: 'service_tickets',
        sujetoId: t.id,
        actorId: input.adminId,
        datos: { suscripcion: s.id, fecha: input.fecha },
      });
      const mensaje = `Acalud retirará los ejemplares de la ludoteca el ${fechaAr(input.fecha)}.`;
      await avisarEncargado(repos, s.id, {
        tipo: 'ticket_actualizado',
        titulo: 'Retiro de la ludoteca coordinado',
        mensaje,
        payload: { institucion: t.institucion, titulo: 'Retiro de la ludoteca coordinado', mensaje },
      });
    });
  }
}

/**
 * CU-34 A5 (verificación) · Un ítem del acta: estado recibido, notas y cargo por reposición; en la
 * misma transacción desvincula el ejemplar según cómo llegó (RN-34.1; faltante → lost + retired, V4).
 */
export class VerificarItemActa {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { ticketId: string; itemId: string; adminId: string; condicion: CondicionRecibida; cargo: number; notas: string | null }): Promise<void> {
    await this.uow.transaccion(async (repos) => {
      const t = await recuperoAbierto(repos, input.ticketId);
      if (t.estado !== 'in_progress') throw new OperacionDeTicketInvalida('Primero coordiná la fecha del retiro.');
      const item = await repos.adminRecuperos.bloquearItem(t.id, input.itemId);
      if (item === null) throw new TicketNoEncontrado();
      if (item.verificado) throw new OperacionDeTicketInvalida('Ese ejemplar ya está verificado en el acta.');
      const [e] = await repos.adminSuscripciones.bloquearEjemplares([item.ejemplarId]);
      if (e?.ubicacion === 'on_loan') {
        throw new OperacionDeTicketInvalida(`${e.codigo} figura prestado a un docente: registrá la devolución antes de verificarlo.`);
      }
      await repos.adminRecuperos.verificarItem(item.id, { condicion: input.condicion, cargo: input.cargo, notas: input.notas });
      // Si ya había salido de la escuela (p. ej. a mantenimiento por un ticket), no se toca.
      if (e !== undefined && e.suscripcionId === t.suscripcionId) await repos.adminRecuperos.liberarEjemplar(e.id, input.condicion);
      await repos.auditoria.registrar({
        tipo: 'retrieval_item_verified',
        modulo: 'backoffice',
        sujetoTipo: 'retrieval_items',
        sujetoId: item.id,
        actorId: input.adminId,
        datos: { ticket: t.id, codigo: e?.codigo, condicion: input.condicion, cargo: input.cargo },
      });
    });
  }
}

/**
 * CU-34 A5 (cierre) · "Emitir Acta y Cerrar Suscripción": con el 100% del acta verificado y cero
 * ejemplares vinculados (RN-11; si no, informa cuántos restan), ticket y suscripción closed
 * (trg_subscriptions_validate_close es la última barrera), auditoría y Acta de Recupero al
 * Encargado. RN-34.3: no se borra ningún historial.
 */
export class CerrarSuscripcionConActa {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { ticketId: string; adminId: string }): Promise<{ ejemplares: number; cargoTotal: number }> {
    return this.uow.transaccion(async (repos) => {
      const t = await recuperoAbierto(repos, input.ticketId);
      const s = await repos.adminSuscripciones.bloquear(t.suscripcionId);
      if (s === null || s.estado !== 'retrieving') throw new OperacionDeTicketInvalida('La suscripción no está en retiro.');
      const p = await repos.adminRecuperos.pendientes(t.id, s.id);
      if (p.items > 0 || p.ejemplares > 0) throw new ActaIncompleta(p.items, p.ejemplares);
      await repos.adminRecuperos.cerrar(t.id, s.id);

      const acta = (await repos.adminRecuperos.detalle(t.id))!;
      const cargoTotal = acta.items.reduce((total, i) => total + i.cargo, 0);
      await repos.auditoria.registrar({
        tipo: 'subscription_closed_with_retrieval',
        modulo: 'backoffice',
        sujetoTipo: 'subscriptions',
        sujetoId: s.id,
        actorId: input.adminId,
        datos: { ticket: t.id, ejemplares: acta.items.length, cargo_total: cargoTotal },
      });
      await avisarEncargado(repos, s.id, {
        tipo: 'acta_recupero',
        titulo: 'Acta de Recupero y cierre de la suscripción',
        mensaje: `Se cerró la suscripción. Se conciliaron ${acta.items.length} ejemplares.`,
        payload: {
          institucion: s.institucion,
          numero: s.numeroPresupuesto,
          items: acta.items.map((i) => ({ codigo: i.codigo, titulo: i.titulo, condicion: i.condicionRecibida, cargo: i.cargo, notas: i.notas })),
          cargo_total: cargoTotal,
        },
      });
      return { ejemplares: acta.items.length, cargoTotal };
    });
  }
}
