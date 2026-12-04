import type { StorageProvider } from '../../../platform/storage/storage-provider.port';
import {
  EjemplaresNoDisponibles,
  FlotaInsuficienteParaActivar,
  PagoInicialSeApruebaAlActivar,
  PagoNoRevisable,
  PagoSinComprobante,
  SeleccionNoCoincide,
  SinPagoInicialVigente,
  SuscripcionNoActivable,
  SuscripcionNoEncontrada,
  SuscripcionNoPasaAMora,
} from '../domain/errores';
import type { FichaSuscripcion, FiltroSuscripciones, FilaSuscripcion } from '../domain/ports/admin-suscripciones.repository';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import { fechaAr } from './generar-pdf-presupuesto';
import { BUCKET_COMPROBANTES } from './aprobacion';

/** RNF-02: vida corta del enlace firmado al comprobante (segundos). */
const VIGENCIA_ENLACE = 300;

/** CU-34 pasos 1–3 · Bandeja de suscripciones con alertas priorizadas (RNF-01). Admin en el guard (A1). */
export class VerSuscripcionesAdmin {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}
  async ejecutar(f: FiltroSuscripciones): Promise<{ filas: FilaSuscripcion[]; total: number }> {
    return this.uow.transaccion((repos) => repos.adminSuscripciones.listar(f));
  }
}

/** CU-34 pasos 4–5 · Ficha: institución, contrato, pagos y checklist de flota disponible (FIFO). */
export class VerFichaSuscripcion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}
  async ejecutar(id: string): Promise<FichaSuscripcion> {
    const f = await this.uow.transaccion((repos) => repos.adminSuscripciones.ficha(id));
    if (f === null) throw new SuscripcionNoEncontrada();
    return f;
  }
}

/** CU-34 paso 5 (RNF-02) · Visor seguro del comprobante de un pago. */
export class VerComprobanteAdmin {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly storage: StorageProvider,
  ) {}
  async ejecutar(suscripcionId: string, pagoId: string): Promise<{ url: string; expiraEnSegundos: number }> {
    const c = await this.uow.transaccion((repos) => repos.adminSuscripciones.comprobante(suscripcionId, pagoId));
    if (c === null) throw new SuscripcionNoEncontrada();
    if (c.ruta === null) throw new PagoSinComprobante();
    return { url: await this.storage.generarUrlFirmada(BUCKET_COMPROBANTES, c.ruta, VIGENCIA_ENLACE), expiraEnSegundos: VIGENCIA_ENLACE };
  }
}

/** Aviso a la escuela: alerta interna al Encargado solicitante + correo (plantilla del outbox). */
export async function avisarEncargado(
  repos: ReposInstitucional,
  suscripcionId: string,
  aviso: { tipo: string; titulo: string; mensaje: string; payload: Record<string, unknown> },
): Promise<void> {
  const c = await repos.adminSuscripciones.contactoEncargado(suscripcionId);
  if (c.usuarioId !== null) {
    await repos.notificaciones.crear({
      destinatarioId: c.usuarioId,
      tipo: aviso.tipo,
      titulo: aviso.titulo,
      mensaje: aviso.mensaje,
      entidadTipo: 'subscriptions',
      entidadId: suscripcionId,
    });
  }
  if (c.email) await repos.outbox.encolar({ tipo: aviso.tipo, destinatario: c.email, payload: aviso.payload });
}

export interface ResultadoActivacion {
  numeroPresupuesto: number;
  institucion: string;
  ejemplares: number;
  codigos: string[];
  proximoVencimiento: string;
}

/**
 * CU-34 pasos 6–11 (A2, A7, RN-34.1, RN-34.2) · "Aprobar Pago y Activar Suscripción": con la
 * suscripción, el pago inicial y los ejemplares elegidos bloqueados, revalida que siga pendiente,
 * que cada ejemplar siga en depósito, intacto y libre, y que las cantidades por juego coincidan
 * EXACTAMENTE con la cotización. Aprueba el pago (si estaba en revisión) con el período real,
 * asigna la flota, activa con start_date/next_billing_date, audita y avisa a la escuela.
 */
export class ActivarSuscripcion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { suscripcionId: string; adminId: string; ejemplares: string[]; inicio: string | null }): Promise<ResultadoActivacion> {
    return this.uow.transaccion(async (repos) => {
      const s = await repos.adminSuscripciones.bloquear(input.suscripcionId);
      if (s === null) throw new SuscripcionNoEncontrada();
      if (s.estado !== 'pending_payment') throw new SuscripcionNoActivable();
      const pago = await repos.adminSuscripciones.bloquearPagoInicial(s.id);
      if (pago === null) throw new SinPagoInicialVigente();

      // A2: si no alcanza la flota de algún juego, se bloquea indicando cuánto falta (enlace a CU-31).
      const pactado = await repos.adminSuscripciones.composicion(s.quoteId);
      const disponibles = await repos.adminSuscripciones.disponiblesPorJuego(pactado.map((p) => p.productoId));
      const faltantes = pactado
        .map((p) => ({ titulo: p.titulo, faltan: p.cantidad - (disponibles.get(p.productoId) ?? 0) }))
        .filter((f) => f.faltan > 0);

      // Paso 8 / A7: ejemplares bloqueados y revalidados.
      const elegidos = await repos.adminSuscripciones.bloquearEjemplares(input.ejemplares);
      const noDisponibles = elegidos
        .filter((e) => e.ubicacion !== 'warehouse' || e.condicion !== 'intact' || e.suscripcionId !== null)
        .map((e) => e.codigo);
      if (noDisponibles.length > 0 || elegidos.length !== input.ejemplares.length) throw new EjemplaresNoDisponibles(noDisponibles);
      if (faltantes.length > 0) throw new FlotaInsuficienteParaActivar(faltantes);

      // RN-34.2: exactamente lo pactado por juego.
      const porJuego = new Map<string, number>();
      for (const e of elegidos) porJuego.set(e.productoId, (porJuego.get(e.productoId) ?? 0) + 1);
      const pactadoPorJuego = new Map(pactado.map((p) => [p.productoId, p]));
      const ajeno = elegidos.find((e) => !pactadoPorJuego.has(e.productoId));
      if (ajeno) throw new SeleccionNoCoincide(`${ajeno.codigo} es de ${ajeno.titulo}, que no está en el presupuesto.`);
      const distinto = pactado.find((p) => (porJuego.get(p.productoId) ?? 0) !== p.cantidad);
      if (distinto) {
        throw new SeleccionNoCoincide(
          `${distinto.titulo}: seleccionaste ${porJuego.get(distinto.productoId) ?? 0} y el presupuesto pide ${distinto.cantidad}.`,
        );
      }

      const inicio = input.inicio ?? (await repos.adminSuscripciones.hoy());
      const proximo = await repos.adminSuscripciones.activar(s.id, inicio);
      if (pago.estado === 'pending_review') await repos.adminSuscripciones.aprobarPagoInicial(pago.id, inicio, proximo);
      await repos.adminSuscripciones.asignarEjemplares(s.id, input.ejemplares);
      const codigos = elegidos.map((e) => e.codigo).sort();
      await repos.auditoria.registrar({
        tipo: 'subscription_activated',
        modulo: 'backoffice',
        sujetoTipo: 'subscriptions',
        sujetoId: s.id,
        actorId: input.adminId,
        datos: { numero_presupuesto: s.numeroPresupuesto, inicio, proximo_vencimiento: proximo, codigos },
      });
      await avisarEncargado(repos, s.id, {
        tipo: 'suscripcion_activada',
        titulo: 'Tu ludoteca está activa',
        mensaje: `Acalud activó la suscripción y asignó ${codigos.length} ejemplares en comodato. Próxima facturación: ${fechaAr(proximo)}.`,
        payload: { institucion: s.institucion, proximo: fechaAr(proximo), codigos },
      });
      return { numeroPresupuesto: s.numeroPresupuesto, institucion: s.institucion, ejemplares: codigos.length, codigos, proximoVencimiento: proximo };
    });
  }
}

/**
 * CU-34 A2 (pago inicial) y A6 (renovaciones) · "Rechazar Comprobante" con motivo obligatorio:
 * pending_review → rejected (el motivo lo ve el Encargado en CU-37 y puede subir otro). La
 * suscripción no cambia de estado.
 */
export class RechazarPagoSuscripcion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { suscripcionId: string; pagoId: string; adminId: string; motivo: string }): Promise<void> {
    await this.uow.transaccion(async (repos) => {
      const s = await repos.adminSuscripciones.bloquear(input.suscripcionId);
      if (s === null) throw new SuscripcionNoEncontrada();
      const p = await repos.adminSuscripciones.bloquearPago(s.id, input.pagoId);
      if (p === null) throw new SuscripcionNoEncontrada();
      if (p.estado !== 'pending_review') throw new PagoNoRevisable();
      await repos.adminSuscripciones.rechazarPago(p.id, input.motivo);
      await repos.auditoria.registrar({
        tipo: 'subscription_payment_rejected',
        modulo: 'backoffice',
        sujetoTipo: 'subscription_payments',
        sujetoId: p.id,
        actorId: input.adminId,
        datos: { suscripcion: s.id, motivo: input.motivo },
      });
      await avisarEncargado(repos, s.id, {
        tipo: 'pago_b2b_rechazado',
        titulo: 'Revisá tu comprobante de pago',
        mensaje: `Acalud no pudo validar el comprobante. Motivo: ${input.motivo}. Podés subir uno nuevo desde Suscripción y cotizaciones.`,
        payload: { institucion: s.institucion, motivo: input.motivo },
      });
    });
  }
}

/**
 * CU-34 A6 · Pago de renovación validado: el comprobante pasa a approved, next_billing_date se
 * extiende hasta el fin del período pagado y, si estaba en past_due, la suscripción vuelve a
 * active (se rehabilitan los préstamos, CU-23). Audita y avisa a la escuela.
 */
export class AprobarPagoRenovacion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { suscripcionId: string; pagoId: string; adminId: string }): Promise<{ proximoVencimiento: string; reactivada: boolean }> {
    return this.uow.transaccion(async (repos) => {
      const s = await repos.adminSuscripciones.bloquear(input.suscripcionId);
      if (s === null) throw new SuscripcionNoEncontrada();
      const p = await repos.adminSuscripciones.bloquearPago(s.id, input.pagoId);
      if (p === null) throw new SuscripcionNoEncontrada();
      if (p.estado !== 'pending_review') throw new PagoNoRevisable();
      if (s.estado === 'pending_payment') throw new PagoInicialSeApruebaAlActivar();
      if (s.estado !== 'active' && s.estado !== 'past_due') throw new SuscripcionNoActivable();

      await repos.adminSuscripciones.aprobarPago(p.id);
      const proximo = await repos.adminSuscripciones.renovar(s.id, p.periodoFin);
      const reactivada = s.estado === 'past_due';
      await repos.auditoria.registrar({
        tipo: 'subscription_renewal_approved',
        modulo: 'backoffice',
        sujetoTipo: 'subscriptions',
        sujetoId: s.id,
        actorId: input.adminId,
        datos: { pago: p.id, proximo_vencimiento: proximo, sale_de_mora: reactivada },
      });
      await avisarEncargado(repos, s.id, {
        tipo: 'pago_b2b_aprobado',
        titulo: 'Pago de la suscripción acreditado',
        mensaje: `Acalud validó el pago. Próximo vencimiento: ${fechaAr(proximo)}.${reactivada ? ' La suscripción vuelve a estar al día.' : ''}`,
        payload: { institucion: s.institucion, proximo: fechaAr(proximo), reactivada },
      });
      return { proximoVencimiento: proximo, reactivada };
    });
  }
}

/**
 * CU-34 A6 · Vencido el período de gracia sin pago, el Administrador pasa la suscripción a
 * past_due (manual, decisión V1): se suspenden los préstamos nuevos (CU-23) y las devoluciones
 * siguen habilitadas (CU-24). Audita y avisa a la escuela.
 */
export class PasarSuscripcionAMora {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { suscripcionId: string; adminId: string }): Promise<void> {
    await this.uow.transaccion(async (repos) => {
      const s = await repos.adminSuscripciones.bloquear(input.suscripcionId);
      if (s === null) throw new SuscripcionNoEncontrada();
      if (s.estado !== 'active') throw new SuscripcionNoPasaAMora();
      await repos.adminSuscripciones.pasarAMora(s.id);
      await repos.auditoria.registrar({
        tipo: 'subscription_marked_past_due',
        modulo: 'backoffice',
        sujetoTipo: 'subscriptions',
        sujetoId: s.id,
        actorId: input.adminId,
        datos: { vencimiento: s.proximoVencimiento },
      });
      await avisarEncargado(repos, s.id, {
        tipo: 'suscripcion_en_mora',
        titulo: 'Suscripción con pago pendiente',
        mensaje: 'Los préstamos quedan suspendidos hasta regularizar el pago; las devoluciones siguen habilitadas.',
        payload: { institucion: s.institucion, vencimiento: s.proximoVencimiento ? fechaAr(s.proximoVencimiento) : null },
      });
    });
  }
}
