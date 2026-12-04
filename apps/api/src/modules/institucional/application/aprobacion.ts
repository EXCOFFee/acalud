import { detectarTipoReal } from '../../../platform/archivos/tipo-real';
import type { StorageProvider } from '../../../platform/storage/storage-provider.port';
import {
  ComodatoNoAceptado,
  ComprobanteInvalido,
  ComprobanteNoAlmacenado,
  PlantelNoVisible,
  PresupuestoVencido,
  PresupuestoYaProcesado,
  SoloEncargadoApruebaPresupuesto,
} from '../domain/errores';
import type { CotizacionBloqueada, DatosTransferenciaAcalud, PresupuestoPorAprobar } from '../domain/ports/aprobacion.repository';
import type { CicloFacturacion } from '../domain/ports/cotizaciones.repository';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type { EstadoCotizacion } from '../domain/ports/presupuestos.repository';
import { fechaAr } from './generar-pdf-presupuesto';
import { autorizarEncargado } from './plantel';

/** Bucket PRIVADO de comprobantes de pago (RNF-02): se guarda la ruta, nunca una URL pública. */
export const BUCKET_COMPROBANTES = 'comprobantes';
/** A4: límite del comprobante (el CU da 5 MB como ejemplo). */
export const TAMANIO_MAXIMO_COMPROBANTE = 5 * 1024 * 1024;

/** Paso 2 / A1: Encargado activo de ESA institución (docente → 403, ajeno → 404). */
export const autorizarAprobacion = (repos: ReposInstitucional, institucionId: string, usuarioId: string) =>
  autorizarEncargado(repos, institucionId, usuarioId, () => new SoloEncargadoApruebaPresupuesto());

/** CU-18 paso 1 · Presupuestos enviados y vigentes. Los vencidos pasan antes a 'expired' (A2). */
export class VerPresupuestosPorAprobar {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<PresupuestoPorAprobar[]> {
    return this.uow.transaccion(async (repos) => {
      await autorizarAprobacion(repos, input.institucionId, input.usuarioId);
      await repos.aprobacion.vencerPresupuestos(input.institucionId);
      return repos.aprobacion.porAprobar(input.institucionId);
    });
  }
}

/** Lo que ve el Encargado (paso 3): sin datos internos de Acalud (flota, stock, encargado). */
export interface PresupuestoParaEncargado {
  id: string;
  numero: number;
  estado: EstadoCotizacion;
  emitidoEn: Date;
  validaHasta: string | null;
  institucion: { razonSocial: string; cuit: string; entidadFacturacion: string | null };
  items: { titulo: string; cantidad: number }[];
  jornadas: number;
  ciclo: CicloFacturacion;
  precio: number | null;
  notas: string | null;
  tienePdf: boolean;
  /** Paso 6: solo mientras se puede aprobar (sent y vigente). */
  transferencia: (DatosTransferenciaAcalud & { referencia: string }) | null;
}

/**
 * CU-18 pasos 2–3 (+ A1, A2) · Resumen definitivo del presupuesto para el Encargado. Si venció,
 * pasa a 'expired' en el momento (A2) y se devuelve así, para que la pantalla ofrezca CU-17.
 */
export class VerPresupuestoEncargado {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly transferencia: DatosTransferenciaAcalud,
  ) {}

  async ejecutar(input: { institucionId: string; cotizacionId: string; usuarioId: string }): Promise<PresupuestoParaEncargado> {
    return this.uow.transaccion(async (repos) => {
      await autorizarAprobacion(repos, input.institucionId, input.usuarioId);
      await repos.aprobacion.vencerPresupuestos(input.institucionId);
      const d = await repos.presupuestos.detalle(input.cotizacionId);
      // Otra escuela: 404, sin revelar que existe.
      if (d === null || d.institucion.id !== input.institucionId) throw new PlantelNoVisible();
      return {
        id: d.id,
        numero: d.numero,
        estado: d.estado,
        emitidoEn: d.actualizadaEn,
        validaHasta: d.validaHasta,
        institucion: {
          razonSocial: d.institucion.razonSocial,
          cuit: d.institucion.cuit,
          entidadFacturacion: d.institucion.entidadFacturacion,
        },
        items: d.items.map((i) => ({ titulo: i.titulo, cantidad: i.cantidad })),
        jornadas: d.jornadas,
        ciclo: d.ciclo,
        precio: d.precio,
        notas: d.notas,
        tienePdf: d.tienePdf,
        transferencia: d.estado === 'sent' ? { ...this.transferencia, referencia: `Presupuesto #${d.numero}` } : null,
      };
    });
  }
}

/**
 * CU-18 A4 / CU-37 A3: comprobante presente, PDF/JPG/PNG REAL (RNF-02: por su firma, no por la
 * extensión) y hasta 5 MB, con el error específico de cada caso.
 */
export function validarComprobante(
  comprobante: Buffer | null,
  metodo: 'transfer' | 'purchase_order',
): { tipo: string; extension: string } {
  if (comprobante === null || comprobante.length === 0) {
    throw new ComprobanteInvalido(metodo === 'purchase_order' ? 'Adjuntá la orden de compra.' : 'Adjuntá el comprobante de la transferencia.');
  }
  if (comprobante.length > TAMANIO_MAXIMO_COMPROBANTE) throw new ComprobanteInvalido('El comprobante no puede superar los 5 MB.');
  const tipo = detectarTipoReal(comprobante);
  if (tipo === null) throw new ComprobanteInvalido('El comprobante debe ser un PDF, JPG o PNG.');
  return tipo;
}

/**
 * Pasos 2 y 9 (A2, A5, RN-18.1, RN-18.2): sobre la fila ya bloqueada, ¿se puede aprobar?
 * Una cotización de otra escuela responde 404, sin revelar que existe.
 */
export function exigirAprobable(c: CotizacionBloqueada | null, institucionId: string): CotizacionBloqueada & { precio: number; validaHasta: string } {
  if (c === null || c.institucionId !== institucionId) throw new PlantelNoVisible();
  // A2: vencida por fecha, o ya marcada 'expired' (al listar, al abrir o en el paso previo).
  if ((c.estado === 'sent' && c.vencida) || (c.estado === 'expired' && c.validaHasta !== null)) {
    throw new PresupuestoVencido(fechaAr(c.validaHasta!));
  }
  if (c.estado !== 'sent' || c.tieneSuscripcion) throw new PresupuestoYaProcesado(c.estado);
  return c as CotizacionBloqueada & { precio: number; validaHasta: string };
}

/**
 * CU-18 pasos 4–11 (A2, A4, A5, A7) · Aprobación con Transferencia u Orden de Compra: acepta el
 * comodato (RN-03), guarda el comprobante en el bucket privado y, en UNA transacción con la
 * cotización bloqueada, la pasa a approved, crea la suscripción pending_payment y el primer pago
 * pending_review, audita y avisa a Acalud (CU-34) y al Encargado. Si algo falla: rollback y el
 * comprobante subido se borra (best-effort).
 */
export class AprobarPresupuestoConComprobante {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly storage: StorageProvider,
  ) {}

  async ejecutar(input: {
    institucionId: string;
    cotizacionId: string;
    usuarioId: string;
    metodo: 'transfer' | 'purchase_order';
    aceptaComodato: boolean;
    comprobante: Buffer | null;
  }): Promise<{ suscripcionId: string; numero: number }> {
    // Paso 8 / A4: validaciones del envío, con el error específico de cada caso.
    if (!input.aceptaComodato) throw new ComodatoNoAceptado();
    const tipo = validarComprobante(input.comprobante, input.metodo);

    // A2: si venció, queda expired aunque la aprobación se rechace (transacción aparte).
    await this.uow.transaccion(async (repos) => {
      await autorizarAprobacion(repos, input.institucionId, input.usuarioId);
      await repos.aprobacion.vencerPresupuestos(input.institucionId);
    });

    let subido = null as string | null; // se asigna dentro de la transacción
    try {
      return await this.uow.transaccion(async (repos) => {
        const { nombreInstitucion, miembroCaller } = await autorizarAprobacion(repos, input.institucionId, input.usuarioId);
        // Paso 9 (RNF-03): fila bloqueada mientras se aprueba.
        const c = exigirAprobable(await repos.aprobacion.bloquear(input.cotizacionId), input.institucionId);

        const ruta = `suscripciones/${input.institucionId}/${input.cotizacionId}/comprobante-${Date.now()}.${tipo.extension}`;
        try {
          await this.storage.subirArchivo(BUCKET_COMPROBANTES, ruta, input.comprobante!, tipo.tipo);
        } catch {
          throw new ComprobanteNoAlmacenado(); // A7
        }
        subido = ruta;

        const { suscripcionId } = await repos.aprobacion.aprobar({
          cotizacionId: input.cotizacionId,
          institucionId: input.institucionId,
          ciclo: c.ciclo,
          precio: c.precio,
          metodo: input.metodo,
          comprobante: ruta,
          pagoAprobado: false,
        });
        await repos.auditoria.registrar({
          tipo: 'quote_approved_payment_submitted',
          modulo: 'b2b',
          sujetoTipo: 'subscriptions',
          sujetoId: suscripcionId,
          actorId: input.usuarioId,
          datos: { cotizacion: input.cotizacionId, numero: c.numero, metodo: input.metodo, importe: c.precio, comodato_aceptado: true },
        });
        await avisarAprobacion(repos, {
          cotizacionId: input.cotizacionId,
          numero: c.numero,
          institucion: nombreInstitucion,
          metodo: input.metodo,
          emailEncargado: miembroCaller.email,
        });
        return { suscripcionId, numero: c.numero };
      });
    } catch (e) {
      if (subido !== null) await this.storage.eliminarArchivo(BUCKET_COMPROBANTES, subido).catch(() => undefined);
      throw e;
    }
  }
}

const METODOS: Record<string, string> = { transfer: 'transferencia bancaria', purchase_order: 'orden de compra', mercado_pago: 'Mercado Pago' };

/** Paso 10: alerta a los administradores (CU-34) + correo de confirmación al Encargado. */
export async function avisarAprobacion(
  repos: ReposInstitucional,
  d: { cotizacionId: string; numero: number; institucion: string; metodo: string; emailEncargado: string | null },
): Promise<void> {
  for (const admin of await repos.cotizaciones.administradores()) {
    await repos.notificaciones.crear({
      destinatarioId: admin,
      tipo: 'presupuesto_aprobado',
      titulo: `Presupuesto #${d.numero} aprobado`,
      mensaje: `${d.institucion} aprobó el presupuesto #${d.numero} y registró el pago por ${METODOS[d.metodo] ?? d.metodo}. Validá el pago, asigná los ejemplares y activá la suscripción.`,
      entidadTipo: 'b2b_quotes',
      entidadId: d.cotizacionId,
    });
  }
  if (d.emailEncargado) {
    await repos.outbox.encolar({
      tipo: 'presupuesto_aprobado',
      destinatario: d.emailEncargado,
      payload: { numero: d.numero, institucion: d.institucion, metodo: METODOS[d.metodo] ?? d.metodo },
    });
  }
}

/**
 * CU-18 A3 · El Encargado rechaza el presupuesto (motivo opcional): sent → rejected, sin
 * suscripción. Audita y avisa a Acalud. El motivo va a la auditoría y al aviso, no a admin_notes
 * (que son las condiciones que escribió Acalud).
 */
export class RechazarPresupuestoEncargado {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; cotizacionId: string; usuarioId: string; motivo: string | null }): Promise<{ numero: number }> {
    await this.uow.transaccion(async (repos) => {
      await autorizarAprobacion(repos, input.institucionId, input.usuarioId);
      await repos.aprobacion.vencerPresupuestos(input.institucionId);
    });
    return this.uow.transaccion(async (repos) => {
      const { nombreInstitucion } = await autorizarAprobacion(repos, input.institucionId, input.usuarioId);
      const c = exigirAprobable(await repos.aprobacion.bloquear(input.cotizacionId), input.institucionId);
      await repos.aprobacion.rechazar(input.cotizacionId);
      await repos.auditoria.registrar({
        tipo: 'b2b_quote_rejected_by_institution',
        modulo: 'b2b',
        sujetoTipo: 'b2b_quotes',
        sujetoId: input.cotizacionId,
        actorId: input.usuarioId,
        datos: { numero: c.numero, motivo: input.motivo },
      });
      for (const admin of await repos.cotizaciones.administradores()) {
        await repos.notificaciones.crear({
          destinatarioId: admin,
          tipo: 'presupuesto_rechazado',
          titulo: `Presupuesto #${c.numero} rechazado`,
          mensaje: `${nombreInstitucion} rechazó el presupuesto #${c.numero}.${input.motivo ? ` Motivo: ${input.motivo}` : ''}`,
          entidadTipo: 'b2b_quotes',
          entidadId: input.cotizacionId,
        });
      }
      return { numero: c.numero };
    });
  }
}
