import { descripcionRetiro, MOTIVOS_CANCELACION, type PedidoCancelacion, validarCancelacion } from '../domain/cancelacion';
import {
  AltaPendienteNoSeCancelaConActa,
  BajaEnCurso,
  CancelacionInvalida,
  NoEsAltaPendiente,
  PrestamosAbiertosImpidenBaja,
  SinSuscripcionParaCancelar,
  SoloEncargadoCancela,
  SuscripcionFinalizada,
} from '../domain/errores';
import type { EjemplarARestituir, PrestamoPendiente, RetiroVigente, SuscripcionParaBaja } from '../domain/ports/cancelacion.repository';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import { autorizarEncargado } from './plantel';

const hoyAr = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const autorizar = (repos: ReposInstitucional, institucionId: string, usuarioId: string) =>
  autorizarEncargado(repos, institucionId, usuarioId, () => new SoloEncargadoCancela());

export interface VistaCancelacion {
  suscripcion: SuscripcionParaBaja | null;
  ejemplares: EjemplarARestituir[];
  prestamosAbiertos: PrestamoPendiente[];
  /** A2: proceso de baja en curso (o el último, si la suscripción ya cerró). */
  retiro: RetiroVigente | null;
  motivos: { valor: string; texto: string }[];
}

/** CU-20 pasos 1–4 (A1, A2, A3) · Pantalla de confirmación de baja. */
export class VerCancelacion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<VistaCancelacion> {
    return this.uow.transaccion(async (repos) => {
      await autorizar(repos, input.institucionId, input.usuarioId);
      const r = repos.cancelacion;
      const s = await r.suscripcion(input.institucionId);
      return {
        suscripcion: s,
        ejemplares: s ? await r.ejemplares(s.id) : [],
        prestamosAbiertos: s ? await r.prestamosAbiertos(s.id) : [],
        retiro: s ? await r.retiroVigente(s.id) : null,
        motivos: Object.entries(MOTIVOS_CANCELACION).map(([valor, texto]) => ({ valor, texto })),
      };
    });
  }
}

/** A2: estados que no admiten la baja por este flujo. */
async function exigirCancelable(repos: ReposInstitucional, s: SuscripcionParaBaja): Promise<void> {
  if (s.estado === 'cancellation_requested' || s.estado === 'retrieving') throw new BajaEnCurso((await repos.cancelacion.retiroVigente(s.id))?.numero ?? null);
  if (s.estado === 'closed' || s.estado === 'cancelled') throw new SuscripcionFinalizada();
  if (s.estado === 'pending_payment') throw new AltaPendienteNoSeCancelaConActa();
}

/** CU-20 pasos 5–11 (A1–A7) · "Confirmar Solicitud de Cancelación". */
export class SolicitarCancelacion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: PedidoCancelacion & { institucionId: string; usuarioId: string }): Promise<{ numero: number; ejemplares: number }> {
    const errores = validarCancelacion(input, hoyAr()); // paso 7 / A5
    if (errores.length > 0) throw new CancelacionInvalida(errores);
    return this.uow.transaccion(async (repos) => {
      const { miembroCaller, nombreInstitucion } = await autorizar(repos, input.institucionId, input.usuarioId);
      const r = repos.cancelacion;
      const vista = await r.suscripcion(input.institucionId);
      if (vista === null) throw new SinSuscripcionParaCancelar();
      // Paso 8 (RNF-03): con la suscripción bloqueada, revalida estado y préstamos abiertos.
      const s = await r.bloquear(vista.id);
      await exigirCancelable(repos, s);
      if ((await r.prestamosAbiertos(s.id)).length > 0) throw new PrestamosAbiertosImpidenBaja(); // A3 / RN-20.1
      const inventario = await r.ejemplares(s.id);
      // Paso 9 (A6: sin ejemplares, el ticket va igual para el cierre administrativo en CU-34).
      const baja = await r.solicitarBaja({ suscripcionId: s.id, miembroId: miembroCaller.id, descripcion: descripcionRetiro(input), fecha: input.fecha });
      await repos.auditoria.registrar({
        tipo: 'subscription_cancellation_requested',
        modulo: 'b2b',
        sujetoTipo: 'subscriptions',
        sujetoId: s.id,
        actorId: input.usuarioId,
        datos: { ticket: baja.numero, ejemplares_en_acta: baja.ejemplares, motivo: input.motivo, estado_anterior: s.estado },
      });
      // Paso 10: aviso a Acalud con el número de ticket y constancia al Encargado con el inventario.
      for (const admin of await repos.cotizaciones.administradores()) {
        await repos.notificaciones.crear({
          destinatarioId: admin,
          tipo: 'subscription_cancellation_requested',
          titulo: `Baja solicitada · Ticket #${baja.numero}`,
          mensaje: `${nombreInstitucion} pidió la baja de la ludoteca. Coordiná el retiro de ${baja.ejemplares} ejemplar(es) y completá el acta.`,
          entidadTipo: 'service_tickets',
          entidadId: baja.ticketId,
        });
      }
      await repos.outbox.encolar({
        tipo: 'baja_solicitada',
        destinatario: miembroCaller.email,
        payload: {
          institucion: nombreInstitucion,
          numero: baja.numero,
          fecha: input.fecha,
          ejemplares: inventario.map((e) => `${e.titulo} (${e.codigo})`),
        },
      });
      return { numero: baja.numero, ejemplares: baja.ejemplares };
    });
  }
}

/** CU-20 A2 (pending_payment) · Cancela el alta pendiente, sin acta de recupero, y avisa a Acalud. */
export class CancelarAltaPendiente {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<void> {
    await this.uow.transaccion(async (repos) => {
      const { nombreInstitucion } = await autorizar(repos, input.institucionId, input.usuarioId);
      const vista = await repos.cancelacion.suscripcion(input.institucionId);
      if (vista === null) throw new SinSuscripcionParaCancelar();
      const s = await repos.cancelacion.bloquear(vista.id);
      if (s.estado !== 'pending_payment') throw new NoEsAltaPendiente();
      await repos.cancelacion.cancelarAlta(s.id);
      await repos.auditoria.registrar({
        tipo: 'subscription_pending_cancelled',
        modulo: 'b2b',
        sujetoTipo: 'subscriptions',
        sujetoId: s.id,
        actorId: input.usuarioId,
        datos: { presupuesto: s.numeroPresupuesto },
      });
      for (const admin of await repos.cotizaciones.administradores()) {
        await repos.notificaciones.crear({
          destinatarioId: admin,
          tipo: 'subscription_pending_cancelled',
          titulo: `Alta cancelada · Presupuesto #${s.numeroPresupuesto}`,
          mensaje: `${nombreInstitucion} canceló el alta pendiente de pago del presupuesto #${s.numeroPresupuesto}.`,
          entidadTipo: 'subscriptions',
          entidadId: s.id,
        });
      }
    });
  }
}
