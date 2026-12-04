import type { StorageProvider } from '../../../platform/storage/storage-provider.port';
import {
  ComprobanteNoAlmacenado,
  ComprobanteYaInformado,
  PagoNoReemplazable,
  PagoSinComprobante,
  PlantelNoVisible,
  SoloEncargadoVeSuscripcion,
  SuscripcionNoAdmitePagos,
} from '../domain/errores';
import type { DatosTransferenciaAcalud } from '../domain/ports/aprobacion.repository';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type {
  CotizacionVista,
  EscuelaEncargada,
  PagoVista,
  SuscripcionVista,
} from '../domain/ports/suscripcion.repository';
import { BUCKET_COMPROBANTES, validarComprobante } from './aprobacion';
import { fechaAr } from './generar-pdf-presupuesto';
import { autorizarEncargado } from './plantel';

/** RNF-02: vida corta del enlace firmado al comprobante (segundos). */
const VIGENCIA_ENLACE = 300;

/** Paso 2 / A1 / RN-37.5: Encargado activo de ESA institución (docente → 403, ajeno → 404). */
export const autorizarVistaSuscripcion = (repos: ReposInstitucional, institucionId: string, usuarioId: string) =>
  autorizarEncargado(repos, institucionId, usuarioId, () => new SoloEncargadoVeSuscripcion());

/** CU-37 A7: escuelas donde el usuario es Encargado activo (para el selector). */
export class VerEscuelasEncargadas {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(usuarioId: string): Promise<EscuelaEncargada[]> {
    return this.uow.transaccion((repos) => repos.suscripcion.escuelasComoEncargado(usuarioId));
  }
}

export interface VistaLudoteca {
  suscripcion: SuscripcionVista | null;
  /** Paso 3 Bloque 3 / A6: solo en active o past_due y sin comprobante vigente para el próximo período. */
  puedeInformarRenovacion: boolean;
  cotizaciones: CotizacionVista[];
  pagos: PagoVista[];
  /** Paso 5: datos para transferir, solo si hay algo para pagar (renovación o reemplazo). */
  transferencia: (DatosTransferenciaAcalud & { referencia: string }) | null;
}

/**
 * CU-37 pasos 1–3 (A1, A2, A6) · Suscripción, cotizaciones y pagos de la institución. Solo
 * consulta: no cambia la suscripción ni las cotizaciones (RN-37.1, RN-37.4). Única excepción, la
 * misma que en CU-18 A2: los presupuestos enviados con vigencia vencida se muestran ya como vencidos.
 */
export class VerLudoteca {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly transferencia: DatosTransferenciaAcalud,
  ) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<VistaLudoteca> {
    return this.uow.transaccion(async (repos) => {
      await autorizarVistaSuscripcion(repos, input.institucionId, input.usuarioId);
      await repos.aprobacion.vencerPresupuestos(input.institucionId);
      const suscripcion = await repos.suscripcion.suscripcionActual(input.institucionId);
      const puedeInformarRenovacion =
        suscripcion !== null &&
        (suscripcion.estado === 'active' || suscripcion.estado === 'past_due') &&
        suscripcion.proximoVencimiento !== null &&
        !suscripcion.proximoPeriodoInformado;
      const pagos = await repos.suscripcion.pagos(input.institucionId);
      const hayQuePagar = puedeInformarRenovacion || pagos.some((p) => p.reemplazable);
      return {
        suscripcion,
        puedeInformarRenovacion,
        cotizaciones: await repos.suscripcion.cotizaciones(input.institucionId),
        pagos,
        transferencia:
          hayQuePagar && suscripcion !== null
            ? { ...this.transferencia, referencia: `Suscripción · Presupuesto #${suscripcion.numeroPresupuesto}` }
            : null,
      };
    });
  }
}

/** CU-37 paso 3 (visor seguro, RNF-02) · Enlace firmado y de vida corta al comprobante de un pago propio. */
export class VerComprobantePago {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly storage: StorageProvider,
  ) {}

  async ejecutar(input: { institucionId: string; pagoId: string; usuarioId: string }): Promise<{ url: string; expiraEnSegundos: number }> {
    const c = await this.uow.transaccion(async (repos) => {
      await autorizarVistaSuscripcion(repos, input.institucionId, input.usuarioId);
      return repos.suscripcion.comprobante(input.institucionId, input.pagoId);
    });
    if (c === null) throw new PlantelNoVisible(); // pago de otra escuela: 404 sin revelarlo
    if (c.ruta === null) throw new PagoSinComprobante();
    return { url: await this.storage.generarUrlFirmada(BUCKET_COMPROBANTES, c.ruta, VIGENCIA_ENLACE), expiraEnSegundos: VIGENCIA_ENLACE };
  }
}

/**
 * CU-37 pasos 4–10 (A3, A4, A5, A6, A8) · El Encargado informa el comprobante de un período:
 *  - Renovación: suscripción active o past_due; período desde next_billing_date (+1 mes/año);
 *    importe = agreed_price.
 *  - Reemplazo (A5): de un comprobante rechazado, mismo período e importe; también vale con la
 *    suscripción en pending_payment (pago inicial rechazado). El rechazado queda como historial
 *    (RN-37.3).
 * Con la suscripción bloqueada y RN-37.2 (un comprobante vigente por período, también índice
 * único). Nunca cambia la suscripción (RN-37.4): lo valida Acalud en CU-34.
 */
export class InformarPagoSuscripcion {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly storage: StorageProvider,
  ) {}

  async ejecutar(input: {
    institucionId: string;
    usuarioId: string;
    metodo: 'transfer' | 'purchase_order';
    comprobante: Buffer | null;
    reemplazaPagoId: string | null;
  }): Promise<{ pagoId: string; periodoInicio: string; periodoFin: string }> {
    const tipo = validarComprobante(input.comprobante, input.metodo); // paso 7 / A3
    let subido = null as string | null; // se asigna dentro de la transacción
    try {
      return await this.uow.transaccion(async (repos) => {
        const { nombreInstitucion, miembroCaller } = await autorizarVistaSuscripcion(repos, input.institucionId, input.usuarioId);
        const s = await repos.suscripcion.bloquearActual(input.institucionId); // paso 8
        if (s === null) throw new SuscripcionNoAdmitePagos(null);

        let periodoInicio: string;
        let periodoFin: string | null;
        let importe: number;
        if (input.reemplazaPagoId !== null) {
          // A5: reemplazo de un comprobante rechazado.
          const p = await repos.suscripcion.pago(s.id, input.reemplazaPagoId);
          if (p === null) throw new PlantelNoVisible();
          if (p.estado !== 'rejected') throw new PagoNoReemplazable();
          if (!['pending_payment', 'active', 'past_due'].includes(s.estado)) throw new SuscripcionNoAdmitePagos(s.estado);
          ({ periodoInicio, periodoFin, importe } = p);
        } else {
          // A6: renovaciones solo con la suscripción activa o en mora.
          if ((s.estado !== 'active' && s.estado !== 'past_due') || s.proximoVencimiento === null) throw new SuscripcionNoAdmitePagos(s.estado);
          periodoInicio = s.proximoVencimiento;
          periodoFin = null;
          importe = s.precio;
        }
        const vigente = await repos.suscripcion.vigenteDelPeriodo(s.id, periodoInicio);
        if (vigente !== null) throw new ComprobanteYaInformado(vigente); // A4

        const ruta = `suscripciones/${input.institucionId}/${s.id}/pago-${periodoInicio}-${Date.now()}.${tipo.extension}`;
        try {
          await this.storage.subirArchivo(BUCKET_COMPROBANTES, ruta, input.comprobante!, tipo.tipo);
        } catch {
          throw new ComprobanteNoAlmacenado(); // A8
        }
        subido = ruta;

        const pago = await repos.suscripcion.registrarPago({
          suscripcionId: s.id,
          periodoInicio,
          periodoFin,
          ciclo: s.ciclo,
          importe,
          metodo: input.metodo,
          comprobante: ruta,
        });
        await repos.auditoria.registrar({
          tipo: 'renewal_payment_submitted', // N3
          modulo: 'b2b',
          sujetoTipo: 'subscription_payments',
          sujetoId: pago.id,
          actorId: input.usuarioId,
          datos: { suscripcion: s.id, periodo_inicio: periodoInicio, importe, metodo: input.metodo, reemplaza: input.reemplazaPagoId },
        });
        const periodo = `${fechaAr(periodoInicio)} al ${fechaAr(pago.periodoFin)}`;
        for (const admin of await repos.cotizaciones.administradores()) {
          await repos.notificaciones.crear({
            destinatarioId: admin,
            tipo: 'pago_b2b_informado',
            titulo: `Comprobante a validar · ${nombreInstitucion}`,
            mensaje: `${nombreInstitucion} informó ${input.reemplazaPagoId ? 'un nuevo comprobante (reemplaza uno rechazado)' : 'el pago de renovación'} del período ${periodo}. Validalo en Suscripciones.`,
            entidadTipo: 'subscriptions',
            entidadId: s.id,
          });
        }
        await repos.outbox.encolar({
          tipo: 'pago_b2b_informado',
          destinatario: miembroCaller.email,
          payload: { institucion: nombreInstitucion, periodo, importe },
        });
        return { pagoId: pago.id, periodoInicio, periodoFin: pago.periodoFin };
      });
    } catch (e) {
      if (subido !== null) await this.storage.eliminarArchivo(BUCKET_COMPROBANTES, subido).catch(() => undefined);
      throw e;
    }
  }
}
