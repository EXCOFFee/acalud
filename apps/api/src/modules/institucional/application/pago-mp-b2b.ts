import type { PaymentProvider } from '../../../platform/pagos/payment-provider.port';
import { ComodatoNoAceptado, PagoOnlineNoDisponible } from '../domain/errores';
import type { UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import { autorizarAprobacion, avisarAprobacion, exigirAprobable } from './aprobacion';

/** Direcciones públicas para la preferencia: webhook B2B propio y regreso a la pantalla del presupuesto. */
export interface UrlsPagoB2B {
  apiBaseUrl: string;
  webBaseUrl: string;
}

/**
 * CU-18 A6 (inicio) · "Pagar con Mercado Pago": con el comodato aceptado (RN-03) y el presupuesto
 * aprobable, crea la preferencia por `custom_price` (sin datos de tarjeta: RNF-04) y devuelve a
 * dónde redirigir. La cotización NO cambia acá: se aprueba recién cuando el webhook confirma el
 * pago. La aceptación del comodato queda auditada con su autor.
 */
export class IniciarPagoMercadoPagoB2B {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly pagos: PaymentProvider,
    private readonly urls: UrlsPagoB2B,
  ) {}

  async ejecutar(input: { institucionId: string; cotizacionId: string; usuarioId: string; aceptaComodato: boolean }): Promise<{ urlPago: string }> {
    if (!input.aceptaComodato) throw new ComodatoNoAceptado();
    await this.uow.transaccion(async (repos) => {
      await autorizarAprobacion(repos, input.institucionId, input.usuarioId);
      await repos.aprobacion.vencerPresupuestos(input.institucionId);
    });
    const c = await this.uow.transaccion(async (repos) => {
      await autorizarAprobacion(repos, input.institucionId, input.usuarioId);
      const aprobable = exigirAprobable(await repos.aprobacion.bloquear(input.cotizacionId), input.institucionId);
      await repos.auditoria.registrar({
        tipo: 'quote_mp_checkout_started',
        modulo: 'b2b',
        sujetoTipo: 'b2b_quotes',
        sujetoId: input.cotizacionId,
        actorId: input.usuarioId,
        datos: { numero: aprobable.numero, importe: aprobable.precio, comodato_aceptado: true },
      });
      return aprobable;
    });
    // Fuera de la transacción: una llamada de red no debe retener el bloqueo de la cotización.
    try {
      const pref = await this.pagos.crearPreferencia({
        pedido_id: input.cotizacionId,
        monto_total: c.precio,
        descripcion: `Ludoteca Acalud en comodato · Presupuesto #${c.numero}`,
        url_notificacion: `${this.urls.apiBaseUrl}/api/v1/webhooks/mercadopago/b2b`,
        url_retorno: `${this.urls.webBaseUrl}/institucion/presupuestos?id=${input.cotizacionId}&pago=mercado_pago`,
      });
      return { urlPago: pref.init_point };
    } catch {
      throw new PagoOnlineNoDisponible();
    }
  }
}

export type ResultadoPagoB2B = 'approved' | 'rejected' | 'pending' | 'amount_mismatch' | 'not_approvable' | 'already_processed' | 'quote_not_found';

const redondear2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * CU-18 A6 (webhook) · Procesa un aviso firmado de Mercado Pago para una suscripción B2B.
 * La fuente autoritativa es la consulta server-to-server del pago (no el cuerpo del aviso).
 *  - pending: no se registra (MP volverá a avisar con el estado final).
 *  - rejected: se registra; la cotización sigue 'sent' y el Encargado puede reintentar.
 *  - approved + monto correcto + cotización aprobable: approved, suscripción pending_payment
 *    (la activa CU-34 al asignar flota, RN-18.3) y pago approved con paid_at, en UNA transacción.
 *  - approved pero monto distinto o cotización ya no aprobable: nunca se aprueba en silencio;
 *    queda registrado y se avisa a Acalud para revisarlo (posible reintegro).
 * Idempotente por payment_id, con la cotización bloqueada para ordenar avisos simultáneos.
 */
export class ProcesarPagoMercadoPagoB2B {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly pagos: PaymentProvider,
  ) {}

  async ejecutar(paymentId: string): Promise<ResultadoPagoB2B> {
    const pago = await this.pagos.consultarPago(paymentId);
    if (pago.estado === 'pending') return 'pending';
    const cotizacionId = pago.referencia_externa;

    return this.uow.transaccion(async (repos) => {
      const c = await repos.aprobacion.bloquear(cotizacionId);
      if (c === null) return 'quote_not_found';
      if (await repos.aprobacion.avisoMpProcesado(paymentId)) return 'already_processed';

      const aviso = { paymentId, cotizacionId, estadoMp: pago.estado as 'approved' | 'rejected', monto: pago.monto };
      if (pago.estado === 'rejected') {
        await repos.aprobacion.registrarAvisoMp({ ...aviso, resultado: 'rejected', pagoId: null });
        await repos.auditoria.registrar({
          tipo: 'b2b_mp_payment_rejected',
          modulo: 'b2b',
          sujetoTipo: 'b2b_quotes',
          sujetoId: cotizacionId,
          actorId: null,
          datos: { payment_id: paymentId, numero: c.numero, origen: 'webhook_mercado_pago' },
        });
        return 'rejected';
      }

      const aprobable = c.estado === 'sent' && !c.vencida && !c.tieneSuscripcion && c.precio !== null;
      const montoOk = c.precio !== null && redondear2(pago.monto) === redondear2(c.precio);
      if (!aprobable || !montoOk) {
        const resultado = !aprobable ? 'not_approvable' : 'amount_mismatch';
        await repos.aprobacion.registrarAvisoMp({ ...aviso, resultado, pagoId: null });
        await repos.auditoria.registrar({
          tipo: 'b2b_mp_payment_needs_review',
          modulo: 'b2b',
          sujetoTipo: 'b2b_quotes',
          sujetoId: cotizacionId,
          actorId: null,
          datos: { payment_id: paymentId, numero: c.numero, motivo: resultado, monto_cobrado: pago.monto, monto_acordado: c.precio, estado_cotizacion: c.estado, origen: 'webhook_mercado_pago' },
        });
        const motivo =
          resultado === 'amount_mismatch'
            ? `cobró ${pago.monto} y el importe acordado es ${c.precio}`
            : `la cotización ya no se podía aprobar (estado: ${c.vencida && c.estado === 'sent' ? 'vencida' : c.estado})`;
        for (const admin of await repos.cotizaciones.administradores()) {
          await repos.notificaciones.crear({
            destinatarioId: admin,
            tipo: 'pago_b2b_a_revisar',
            titulo: `Pago de Mercado Pago a revisar · Presupuesto #${c.numero}`,
            mensaje: `Mercado Pago acreditó el pago ${paymentId}, pero ${motivo}. Revisalo (posible reintegro).`,
            entidadTipo: 'b2b_quotes',
            entidadId: cotizacionId,
          });
        }
        return resultado;
      }

      const { suscripcionId, pagoId } = await repos.aprobacion.aprobar({
        cotizacionId,
        institucionId: c.institucionId,
        ciclo: c.ciclo,
        precio: c.precio!,
        metodo: 'mercado_pago',
        comprobante: null,
        pagoAprobado: true,
      });
      await repos.aprobacion.registrarAvisoMp({ ...aviso, resultado: 'approved', pagoId });
      await repos.auditoria.registrar({
        tipo: 'quote_approved_payment_submitted',
        modulo: 'b2b',
        sujetoTipo: 'subscriptions',
        sujetoId: suscripcionId,
        actorId: null,
        datos: { cotizacion: cotizacionId, numero: c.numero, metodo: 'mercado_pago', importe: c.precio, payment_id: paymentId, origen: 'webhook_mercado_pago' },
      });
      const d = (await repos.presupuestos.detalle(cotizacionId))!;
      await avisarAprobacion(repos, {
        cotizacionId,
        numero: c.numero,
        institucion: d.institucion.razonSocial,
        metodo: 'mercado_pago',
        emailEncargado: d.encargado.email,
      });
      return 'approved';
    });
  }
}
