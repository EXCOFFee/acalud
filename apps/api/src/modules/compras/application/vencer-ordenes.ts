import type { ReposCheckout, UnidadDeTrabajoCompras } from '../domain/ports/checkout.repository';
import { estaVencida, MOTIVO_VENCIMIENTO, venceEn } from '../domain/vencimiento';

const LOTE = 200;

export interface ResultadoVencimiento {
  revisadas: number;
  vencidas: number;
}

/**
 * V1 · Vencimiento automático de órdenes B2C `pending` (CU-12 A2/A4/A6; CU-32 admite el
 * «vencimiento» como motivo de cancelación). Cada orden se procesa en SU transacción: se bloquea la
 * fila y se revalida (puede haber pagado, subido el comprobante o ser cancelada mientras tanto),
 * se cancela, se devuelve al stock lo que el kardex registró como vendido (V24) y se avisa al
 * comprador. Una orden que falla no frena a las demás.
 */
export class VencerOrdenes {
  constructor(
    private readonly uow: UnidadDeTrabajoCompras,
    private readonly ahora: () => Date = () => new Date(),
    private readonly alFallar: (ordenId: string, error: unknown) => void = () => undefined,
  ) {}

  async ejecutar(): Promise<ResultadoVencimiento> {
    const momento = this.ahora();
    const candidatas = await this.uow.transaccion((r) => r.adminOrdenes.candidatasAVencer(momento, LOTE));
    let vencidas = 0;
    for (const c of candidatas) {
      if (!estaVencida(c, momento)) continue; // transferencia: todavía dentro de las 48 h hábiles
      try {
        if (await this.uow.transaccion((repos) => this.vencer(repos, c.id, momento))) vencidas += 1;
      } catch (error) {
        this.alFallar(c.id, error);
      }
    }
    return { revisadas: candidatas.length, vencidas };
  }

  private async vencer(repos: ReposCheckout, ordenId: string, ahora: Date): Promise<boolean> {
    const o = await repos.adminOrdenes.bloquear(ordenId);
    if (o === null || o.estado !== 'pending' || !estaVencida(o, ahora)) return false;
    if (!(await repos.adminOrdenes.transicionar(o.id, 'pending', 'cancelled'))) return false;

    const items = await repos.adminOrdenes.vendidoSegunKardex(o.id);
    await repos.adminOrdenes.restituir(items, o.id);
    const unidades = items.reduce((n, i) => n + i.cantidad, 0);
    await repos.auditoria.registrar({
      tipo: 'order_expired_cancelled',
      sujetoId: o.id,
      actorId: null,
      modulo: 'b2c',
      datos: {
        numero: o.numero,
        medio: o.medio,
        creada: o.creada.toISOString(),
        vencio_en: venceEn(o)?.toISOString() ?? null,
        unidades_restituidas: unidades,
        items: items.map((i) => ({ producto_id: i.productoId, cantidad: i.cantidad })),
      },
    });
    await repos.outbox.encolar({
      tipo: 'orden_actualizada',
      destinatario: o.email,
      payload: {
        numero: o.numero,
        pedido_id: o.id,
        titulo: 'Venció la reserva de tu pedido',
        mensaje: `${MOTIVO_VENCIMIENTO[o.medio]} Cancelamos el pedido y liberamos el stock. Si todavía lo querés, podés volver a comprarlo.`,
        tracking: null,
      },
    });
    return true;
  }
}
