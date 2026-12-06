import type { StorageProvider } from '../../../platform/storage/storage-provider.port';
import { DatosDeOrdenInvalidos, OrdenNoEncontrada, OrdenSinComprobante, TransicionDeOrdenInvalida } from '../domain/errores';
import { accionesPermitidas, type AccionAvance, type AccionOrden, AVANCES, cobrada, validarMotivo, validarTracking } from '../domain/orden-admin';
import type { ContadoresOrdenes, FiltroOrdenes, OrdenBloqueada, OrdenDetalle, OrdenFila } from '../domain/ports/admin-ordenes.repository';
import type { ReposCheckout, UnidadDeTrabajoCompras } from '../domain/ports/checkout.repository';

/** Bucket privado de comprobantes (el mismo de B2B, CU-18/37). */
export const BUCKET_COMPROBANTES = 'comprobantes';
/** RNF-02: vida corta del enlace firmado (segundos). */
const VIGENCIA_ENLACE = 300;

/** Correo al comprador (CU-13/CU-14 muestran el estado y el tracking). */
async function avisar(repos: ReposCheckout, o: OrdenBloqueada, titulo: string, mensaje: string, tracking: string | null = null): Promise<void> {
  await repos.outbox.encolar({ tipo: 'orden_actualizada', destinatario: o.email, payload: { numero: o.numero, pedido_id: o.id, titulo, mensaje, tracking } });
}

async function bloquearOrden(repos: ReposCheckout, ordenId: string): Promise<OrdenBloqueada> {
  const o = await repos.adminOrdenes.bloquear(ordenId);
  if (o === null) throw new OrdenNoEncontrada();
  return o;
}

/** A7: la acción tiene que estar habilitada para el estado vigente (revalidado con la fila bloqueada). */
function exigir(o: OrdenBloqueada, accion: AccionOrden): void {
  if (!accionesPermitidas(o.estado, o.medio).includes(accion)) throw new TransicionDeOrdenInvalida(o.estado);
}

/** CU-32 paso 3 (A2) · Bandeja con contadores, filtros y paginación. */
export class VerBandejaOrdenes {
  constructor(private readonly uow: UnidadDeTrabajoCompras) {}

  async ejecutar(f: FiltroOrdenes): Promise<{ contadores: ContadoresOrdenes; datos: OrdenFila[]; total: number }> {
    return this.uow.transaccion(async (repos) => {
      const [contadores, lista] = [await repos.adminOrdenes.contadores(), await repos.adminOrdenes.listar(f)];
      return { contadores, ...lista };
    });
  }
}

/** CU-32 paso 5 · Ficha de la orden con historial y acciones habilitadas. */
export class VerOrdenAdmin {
  constructor(private readonly uow: UnidadDeTrabajoCompras) {}

  async ejecutar(ordenId: string): Promise<OrdenDetalle & { acciones: AccionOrden[] }> {
    const d = await this.uow.transaccion((repos) => repos.adminOrdenes.detalle(ordenId));
    if (d === null) throw new OrdenNoEncontrada();
    return { ...d, acciones: accionesPermitidas(d.estado, d.pago.medio) };
  }
}

/** CU-32 paso 5 / RNF-02 · Enlace firmado y de vida corta al comprobante de transferencia. */
export class VerComprobanteOrden {
  constructor(
    private readonly uow: UnidadDeTrabajoCompras,
    private readonly storage: StorageProvider,
  ) {}

  async ejecutar(ordenId: string): Promise<{ url: string; expiraEnSegundos: number }> {
    const ruta = await this.uow.transaccion((repos) => repos.adminOrdenes.comprobante(ordenId));
    if (ruta === null) throw new OrdenSinComprobante();
    return { url: await this.storage.generarUrlFirmada(BUCKET_COMPROBANTES, ruta, VIGENCIA_ENLACE), expiraEnSegundos: VIGENCIA_ENLACE };
  }
}

const AVISOS: Record<AccionAvance, { titulo: string; mensaje: (t: string | null) => string }> = {
  confirmar_pago: { titulo: 'Confirmamos tu pago', mensaje: () => 'Recibimos tu transferencia. Ya estamos preparando tu pedido.' },
  preparar: { titulo: 'Estamos preparando tu pedido', mensaje: () => 'Tu pedido está en preparación en nuestro depósito.' },
  despachar: { titulo: 'Tu pedido está en camino', mensaje: (t) => `Despachamos tu pedido. Podés seguir el envío con el código ${t ?? ''}.` },
  entregar: { titulo: 'Tu pedido fue entregado', mensaje: () => '¡Que lo disfruten! Ya podés dejar tu reseña pedagógica de los juegos.' },
};

/** CU-32 pasos 6–10 (despacho), A3 (transferencia), A5 (preparación / entrega), A7. */
export class AvanzarOrden {
  constructor(private readonly uow: UnidadDeTrabajoCompras) {}

  async ejecutar(input: { ordenId: string; actorId: string; accion: AccionAvance; tracking?: string | undefined }): Promise<{ numero: string; estado: string; tracking: string | null }> {
    const tracking = input.tracking?.trim() ?? '';
    if (input.accion === 'despachar') {
      const e = validarTracking(tracking); // paso 7 / RN-32.2
      if (e) throw new DatosDeOrdenInvalidos([{ campo: 'tracking_code', mensaje: e }]);
    }
    return this.uow.transaccion(async (repos) => {
      const o = await bloquearOrden(repos, input.ordenId); // paso 8: FOR UPDATE
      exigir(o, input.accion);
      const t = AVANCES[input.accion];
      const ok = await repos.adminOrdenes.transicionar(o.id, t.desde, t.hacia, input.accion === 'despachar' ? tracking : undefined);
      if (!ok) throw new TransicionDeOrdenInvalida(o.estado);
      const nuevoTracking = input.accion === 'despachar' ? tracking : o.tracking;
      await repos.adminOrdenes.auditar({
        accion: t.evento,
        ordenId: o.id,
        actorId: input.actorId,
        antes: { estado: o.estado },
        despues: { estado: t.hacia, ...(input.accion === 'despachar' ? { tracking_code: tracking } : {}) },
      });
      const aviso = AVISOS[input.accion];
      await avisar(repos, o, aviso.titulo, aviso.mensaje(nuevoTracking), input.accion === 'despachar' ? tracking : null);
      return { numero: o.numero, estado: t.hacia, tracking: nuevoTracking };
    });
  }
}

/** CU-32 A4 · Cancelación con restitución del stock según el kardex (RN-32.4, V24, V25). */
export class CancelarOrden {
  constructor(private readonly uow: UnidadDeTrabajoCompras) {}

  async ejecutar(input: { ordenId: string; actorId: string; motivo: string }): Promise<{ numero: string; unidadesRestituidas: number }> {
    const e = validarMotivo(input.motivo);
    if (e) throw new DatosDeOrdenInvalidos([{ campo: 'motivo', mensaje: e }]);
    const motivo = input.motivo.trim();
    return this.uow.transaccion(async (repos) => {
      const o = await bloquearOrden(repos, input.ordenId);
      exigir(o, 'cancelar'); // nunca desde shipped, delivered ni cancelled
      const ok = await repos.adminOrdenes.transicionar(o.id, o.estado, 'cancelled');
      if (!ok) throw new TransicionDeOrdenInvalida(o.estado);
      // V24: solo vuelve lo que el kardex registró como vendido para esta orden (nunca physical_copies).
      const items = await repos.adminOrdenes.vendidoSegunKardex(o.id);
      await repos.adminOrdenes.restituir(items, o.id);
      const unidades = items.reduce((n, i) => n + i.cantidad, 0);
      await repos.adminOrdenes.auditar({
        accion: 'order_cancelled',
        ordenId: o.id,
        actorId: input.actorId,
        antes: { estado: o.estado },
        despues: { estado: 'cancelled', motivo, unidades_restituidas: unidades, items: items.map((i) => ({ producto_id: i.productoId, cantidad: i.cantidad })) },
      });
      const reembolso = cobrada(o.estado) ? ' Como el pago ya se había acreditado, nos vamos a contactar para gestionar el reembolso.' : '';
      await avisar(repos, o, 'Cancelamos tu pedido', `Motivo: ${motivo}.${reembolso}`);
      return { numero: o.numero, unidadesRestituidas: unidades };
    });
  }
}

/** CU-32 A6 · Corrección del código de seguimiento de una orden despachada. */
export class CorregirTrackingOrden {
  constructor(private readonly uow: UnidadDeTrabajoCompras) {}

  async ejecutar(input: { ordenId: string; actorId: string; tracking: string; motivo: string }): Promise<{ numero: string; tracking: string }> {
    const tracking = input.tracking.trim();
    const errores: { campo: string; mensaje: string }[] = [];
    const et = validarTracking(tracking);
    if (et) errores.push({ campo: 'tracking_code', mensaje: et });
    const em = validarMotivo(input.motivo);
    if (em) errores.push({ campo: 'motivo', mensaje: em });
    if (errores.length > 0) throw new DatosDeOrdenInvalidos(errores);
    return this.uow.transaccion(async (repos) => {
      const o = await bloquearOrden(repos, input.ordenId);
      exigir(o, 'corregir_tracking');
      await repos.adminOrdenes.corregirTracking(o.id, tracking);
      await repos.adminOrdenes.auditar({
        accion: 'order_tracking_updated',
        ordenId: o.id,
        actorId: input.actorId,
        antes: { tracking_code: o.tracking },
        despues: { tracking_code: tracking, motivo: input.motivo.trim() },
      });
      await avisar(repos, o, 'Actualizamos el código de seguimiento', `El código correcto para seguir tu envío es ${tracking}.`, tracking);
      return { numero: o.numero, tracking };
    });
  }
}
