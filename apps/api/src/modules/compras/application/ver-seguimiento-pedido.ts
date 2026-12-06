import { OrdenNoEncontrada } from '../domain/errores';
import type { EstadoPedido } from '../domain/pedido';
import type { EventoTrackingCacheado, HitoAuditado, OrdenParaTracking, TrackingRepository } from '../domain/ports/tracking.repository';
import type { ShippingProvider } from '../domain/ports/shipping-provider.port';
import type {
  ClaveHito,
  EventoSeguimiento,
  HitoSeguimiento,
  MovimientosSeguimiento,
  SeguimientoPedido,
} from '../domain/seguimiento';

const TTL_CACHE_MS = 5 * 60 * 1000; // RNF-05: caché de 5 minutos por orden
/** RNF-05: tope estricto a la consulta al correo para no bloquear la pantalla. */
const TIMEOUT_CORREO_MS = 2000;

const OPERADOR = 'Correo Argentino';
/** Portal público del correo, respaldo ante una caída de la consulta (A5). */
const PORTAL_CORREO = 'https://www.correoargentino.com.ar/formularios/e-commerce';

/** A3: dónde y cuándo se retira. Salen de las variables de entorno (V53 y V59). */
export interface DatosRetiro {
  direccion: string | null;
  horario: string | null;
}

/** A2: mensaje según el estado, mientras todavía no hay código de seguimiento. */
const MENSAJE_SIN_DESPACHO: Partial<Record<EstadoPedido, string>> = {
  pending: 'Aguardando confirmación de pago para iniciar la preparación.',
  under_review: 'Estamos verificando tu pago. Te avisaremos por correo cuando quede confirmado.',
  paid: 'Pago confirmado. Tu pedido pasará a preparación a la brevedad.',
  preparing: 'Estamos armando tu paquete en nuestro depósito. En cuanto salga te enviaremos tu código de seguimiento.',
};

/** A3 (V59): equivalentes para el retiro en el punto Acalud, donde no hay código de correo. */
const MENSAJE_RETIRO: Partial<Record<EstadoPedido, string>> = {
  ...MENSAJE_SIN_DESPACHO,
  preparing: 'Estamos armando tu pedido. Te avisaremos por correo cuando esté listo para retirar.',
  shipped: 'Tu pedido está listo para retirar en el punto Acalud.',
  delivered: 'Retiraste tu pedido. ¡Gracias por tu compra!',
};

const ACCIONES_PAGO = ['order_paid_mp', 'order_transfer_approved'];

const porFechaDesc = (a: EventoSeguimiento, b: EventoSeguimiento): number => {
  if (a.fecha === null) return b.fecha === null ? 0 : 1;
  if (b.fecha === null) return -1;
  return b.fecha.localeCompare(a.fecha);
};

const iso = (d: Date | undefined): string | null => (d ? d.toISOString() : null);

/**
 * CU-14 · Seguir Pedido Logístico. Solo lectura sobre las órdenes (RN-14.1: solo las propias):
 * lo único que se escribe es la caché de eventos del correo. Nunca falla por culpa del correo
 * externo (RN-14.4, A5): siempre se devuelve el estado interno y el código de seguimiento.
 */
export class VerSeguimientoPedido {
  constructor(
    private readonly repo: TrackingRepository,
    private readonly shippingProvider: ShippingProvider,
    private readonly retiro: DatosRetiro = { direccion: null, horario: null },
    private readonly timeoutMs: number = TIMEOUT_CORREO_MS,
  ) {}

  async ejecutar(usuarioId: string, ordenId: string): Promise<SeguimientoPedido> {
    const orden = await this.repo.buscarOrdenPropia(usuarioId, ordenId);
    if (!orden) throw new OrdenNoEncontrada(); // A1: ajena o inexistente

    const auditados = await this.repo.hitosAuditados(orden.id);
    const base = {
      numero: orden.numero,
      estado: orden.estado,
      modalidad_envio: orden.modalidad,
      hitos: this.hitos(orden, auditados),
      cancelado_en: null as string | null,
      mensaje: null as string | null,
      despacho: null,
      retiro: null,
      movimientos: this.sinMovimientos(),
    } satisfies SeguimientoPedido;

    if (orden.estado === 'cancelled') {
      // A4: sin consultar al correo.
      const cancelacion = auditados.filter((h) => h.accion === 'order_cancelled' || h.accion === 'order_payment_failed_cancelled').at(-1);
      return { ...base, cancelado_en: iso(cancelacion?.fecha ?? orden.actualizadaEn) };
    }

    if (orden.modalidad === 'acalud_pickup') {
      // A3: retiro presencial, sin correo externo.
      return {
        ...base,
        mensaje: MENSAJE_RETIRO[orden.estado] ?? null,
        retiro: { direccion: this.retiro.direccion, horario: this.retiro.horario, codigo_orden: orden.numero },
      };
    }

    const despachada = orden.estado === 'shipped' || orden.estado === 'delivered';
    const despacho = {
      operador: OPERADOR,
      tracking_code: orden.trackingCode,
      enlace_oficial: PORTAL_CORREO,
      direccion_destino: this.direccion(orden),
    };

    if (!despachada) {
      // A2: todavía sin código de seguimiento → no se consulta al correo.
      return { ...base, mensaje: MENSAJE_SIN_DESPACHO[orden.estado] ?? null };
    }
    if (orden.trackingCode === null) {
      return {
        ...base,
        despacho,
        mensaje: 'Tu pedido ya fue despachado. Todavía no tenemos el código de seguimiento; te lo enviaremos por correo.',
      };
    }

    const movimientos = await this.consultarCorreo(orden.id, orden.trackingCode);
    const mensaje =
      movimientos.estado === 'sin_eventos'
        ? `Tu pedido ya fue despachado (código ${orden.trackingCode}). El correo puede demorar algunas horas en publicar el primer escaneo.`
        : null;
    return { ...base, despacho, movimientos, mensaje };
  }

  /** Bloque 1: cinco etapas con su marca temporal (las de auditoría pueden faltar en órdenes antiguas). */
  private hitos(orden: OrdenParaTracking, auditados: HitoAuditado[]): HitoSeguimiento[] {
    const primera = (acciones: string[]): string | null => iso(auditados.find((h) => acciones.includes(h.accion))?.fecha);
    const orden_: { clave: ClaveHito; fecha: string | null }[] = [
      { clave: 'creado', fecha: orden.creadaEn.toISOString() },
      { clave: 'pagado', fecha: primera(ACCIONES_PAGO) },
      { clave: 'preparacion', fecha: primera(['order_preparing']) },
      { clave: 'despachado', fecha: primera(['order_shipped']) },
      { clave: 'entregado', fecha: primera(['order_delivered']) },
    ];
    return orden_;
  }

  private direccion(o: OrdenParaTracking): string | null {
    const d = o.domicilio;
    if (!d.calle) return null;
    const tramos = [`${d.calle}${d.numero ? ` ${d.numero}` : ''}`, d.localidad, d.provincia].filter((t): t is string => Boolean(t));
    return `${tramos.join(', ')}${d.codigoPostal ? ` (CP ${d.codigoPostal})` : ''}`;
  }

  private sinMovimientos(): MovimientosSeguimiento {
    return { estado: 'no_aplica', estado_actual: null, eventos: [], fecha_estimada_entrega: null, desde_cache: false, ultima_actualizacion: null };
  }

  /** Pasos 4–5 con caché vigente (RNF-05), timeout y degradación controlada (A5, RN-14.4). */
  private async consultarCorreo(ordenId: string, trackingCode: string): Promise<MovimientosSeguimiento> {
    const cache = await this.repo.obtenerEventosCacheados(ordenId);
    const ultimoFetch = cache.at(-1)?.fetchedAt;
    if (ultimoFetch && Date.now() - ultimoFetch.getTime() < TTL_CACHE_MS) return this.desdeCache(cache);

    try {
      const r = await this.conTimeout(this.shippingProvider.consultarTracking(trackingCode));
      await this.repo.reemplazarEventos(
        ordenId,
        r.eventos.map((e) => ({ estado: e.estado, ubicacion: e.ubicacion, descripcion: e.descripcion, fecha: e.fecha ? new Date(e.fecha) : null })),
      );
      const eventos = r.eventos.map((e) => ({ estado: e.estado, ubicacion: e.ubicacion, descripcion: e.descripcion, fecha: e.fecha })).sort(porFechaDesc);
      return {
        estado: eventos.length === 0 ? 'sin_eventos' : 'ok',
        estado_actual: eventos.length === 0 ? null : r.estadoActual,
        eventos,
        fecha_estimada_entrega: r.fechaEstimadaEntrega,
        desde_cache: false,
        ultima_actualizacion: r.ultimaActualizacion,
      };
    } catch {
      // A5: el correo no responde. Se muestra el último estado conocido si existe; si no, solo lo interno.
      if (cache.length > 0) return this.desdeCache(cache);
      return { ...this.sinMovimientos(), estado: 'no_disponible' };
    }
  }

  private conTimeout<T>(promesa: Promise<T>): Promise<T> {
    return new Promise<T>((resolver, rechazar) => {
      const t = setTimeout(() => rechazar(new Error('Timeout del correo')), this.timeoutMs);
      promesa.then(
        (v) => {
          clearTimeout(t);
          resolver(v);
        },
        (e: unknown) => {
          clearTimeout(t);
          rechazar(e instanceof Error ? e : new Error('Falla del correo'));
        },
      );
    });
  }

  private desdeCache(cache: EventoTrackingCacheado[]): MovimientosSeguimiento {
    const eventos = cache
      .map((e) => ({ estado: e.estado, ubicacion: e.ubicacion, descripcion: e.descripcion, fecha: e.fecha ? e.fecha.toISOString() : null }))
      .sort(porFechaDesc);
    return {
      estado: eventos.length === 0 ? 'sin_eventos' : 'ok',
      estado_actual: eventos.at(0)?.estado ?? null,
      eventos,
      fecha_estimada_entrega: null,
      desde_cache: true,
      ultima_actualizacion: cache.at(-1)!.fetchedAt.toISOString(),
    };
  }
}
