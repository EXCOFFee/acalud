import { Body, Controller, Get, HttpCode, HttpException, Param, ParseUUIDPipe, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { AvanzarOrden, CancelarOrden, CorregirTrackingOrden, VerBandejaOrdenes, VerComprobanteOrden, VerOrdenAdmin } from '../../application/admin-ordenes';
import { DatosDeOrdenInvalidos, OrdenNoEncontrada, OrdenSinComprobante, TransicionDeOrdenInvalida } from '../../domain/errores';
import { totalesLinea } from '../../domain/orden-admin';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
export const PROBLEMA_TRANSICION_ORDEN = 'urn:acalud:problema:transicion-orden-invalida';
export const PROBLEMA_DATOS_ORDEN = 'urn:acalud:problema:datos-orden-invalidos';

const bandejaSchema = z.object({
  estado: z.enum(['pending', 'under_review', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled']).optional(),
  medio: z.enum(['mercado_pago', 'bank_transfer']).optional(),
  desde: z.string().regex(FECHA_RE, 'Fecha inválida (AAAA-MM-DD).').optional(),
  hasta: z.string().regex(FECHA_RE, 'Fecha inválida (AAAA-MM-DD).').optional(),
  q: z.string().trim().min(1).max(120).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(100).default(20),
});
const avanceSchema = z.object({
  accion: z.enum(['confirmar_pago', 'preparar', 'despachar', 'entregar']),
  tracking_code: z.string().max(200).optional(),
});
const cancelacionSchema = z.object({ motivo: z.string().max(2000) });
const trackingSchema = z.object({ tracking_code: z.string().max(200), motivo: z.string().max(2000) });

function mapearError(error: unknown): never {
  if (error instanceof OrdenNoEncontrada) throw new HttpException({ title: 'No encontrada', detail: 'No se encontró la orden.' }, 404);
  if (error instanceof OrdenSinComprobante) throw new HttpException({ title: 'Sin comprobante', detail: error.message }, 404);
  if (error instanceof TransicionDeOrdenInvalida) {
    throw new HttpException({ type: PROBLEMA_TRANSICION_ORDEN, title: 'Transición inválida', detail: error.message }, 409); // A7: la web recarga la ficha con el estado vigente
  }
  if (error instanceof DatosDeOrdenInvalidos) throw new HttpException({ type: PROBLEMA_DATOS_ORDEN, title: 'Datos inválidos', detail: error.message, errores: error.errores }, 422);
  throw error;
}

function actor(req: RequestAutenticada): string {
  if (req.autenticado === undefined) throw new UnauthorizedException();
  return req.autenticado.id;
}

/** CU-32 (v2) · Gestionar Órdenes B2C y Despachos (Backoffice). */
@Controller('admin/ordenes')
@UseGuards(AuthGuard, AdminGuard)
export class AdminOrdenesController {
  constructor(
    private readonly bandeja: VerBandejaOrdenes,
    private readonly ficha: VerOrdenAdmin,
    private readonly comprobante: VerComprobanteOrden,
    private readonly avanzar: AvanzarOrden,
    private readonly cancelar: CancelarOrden,
    private readonly corregir: CorregirTrackingOrden,
  ) {}

  /** Paso 3 / A2: contadores, filtros y grilla paginada. */
  @Get()
  async verBandeja(@Query(new ZodValidationPipe(bandejaSchema)) q: z.infer<typeof bandejaSchema>) {
    const r = await this.bandeja.ejecutar(q);
    return {
      contadores: {
        pendientes: r.contadores.pendientes,
        transferencias_por_revisar: r.contadores.transferenciasPorRevisar,
        pagadas: r.contadores.pagadas,
        en_preparacion: r.contadores.enPreparacion,
        despachadas: r.contadores.despachadas,
        en_revision: r.contadores.enRevision,
      },
      datos: r.datos.map((o) => ({
        id: o.id,
        numero: o.numero,
        fecha: o.fecha.toISOString(),
        comprador: o.comprador,
        email: o.email,
        medio: o.medio,
        total: o.total,
        estado: o.estado,
        tiene_comprobante: o.tieneComprobante,
      })),
      paginacion: { pagina: q.pagina, tamanio: q.tamanio, total: r.total },
    };
  }

  /** Paso 5: ficha con comprador, entrega, líneas, totales, pago, historial y acciones. */
  @Get(':id')
  async verFicha(@Param('id', ParseUUIDPipe) id: string) {
    try {
      const d = await this.ficha.ejecutar(id);
      const lineas = d.lineas.map((l) => ({ ...l, ...totalesLinea(l.precioUnitario, l.cantidad, l.descuentoPct) }));
      const r2 = (n: number) => Math.round(n * 100) / 100;
      return {
        id: d.id,
        numero: d.numero,
        fecha: d.fecha.toISOString(),
        estado: d.estado,
        comprador: d.comprador,
        entrega: { calle: d.entrega.calle, numero: d.entrega.numero, localidad: d.entrega.localidad, provincia: d.entrega.provincia, codigo_postal: d.entrega.codigoPostal, servicio: d.entrega.servicio },
        lineas: lineas.map((l) => ({ sku: l.sku, titulo: l.titulo, cantidad: l.cantidad, precio_unitario: l.precioUnitario, descuento_pct: l.descuentoPct, subtotal: l.neto })),
        totales: {
          subtotal: r2(lineas.reduce((n, l) => n + l.bruto, 0)),
          descuento: r2(lineas.reduce((n, l) => n + l.descuento, 0)),
          envio: d.envio,
          total: d.total,
        },
        pago: { medio: d.pago.medio, id_externo: d.pago.idExterno, tiene_comprobante: d.pago.tieneComprobante },
        tracking_code: d.tracking,
        historial: d.historial.map((h) => ({ accion: h.accion, fecha: h.fecha.toISOString(), actor: h.actor, datos: h.datos })),
        acciones: d.acciones,
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Paso 5 / RNF-02: visor seguro del comprobante de transferencia. */
  @Get(':id/comprobante')
  async verComprobante(@Param('id', ParseUUIDPipe) id: string) {
    try {
      const c = await this.comprobante.ejecutar(id);
      return { url: c.url, expira_en_segundos: c.expiraEnSegundos };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Pasos 6–10, A3, A5, A7: confirmar pago, preparar, despachar con tracking o entregar. */
  @Post(':id/transicion')
  @HttpCode(200)
  async transicion(@Req() req: RequestAutenticada, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(avanceSchema)) b: z.infer<typeof avanceSchema>) {
    try {
      const r = await this.avanzar.ejecutar({ ordenId: id, actorId: actor(req), accion: b.accion, tracking: b.tracking_code });
      return { numero: r.numero, estado: r.estado, tracking_code: r.tracking };
    } catch (e) {
      mapearError(e);
    }
  }

  /** A4: cancelación con motivo y restitución del stock vendido. */
  @Post(':id/cancelacion')
  @HttpCode(200)
  async cancelacion(@Req() req: RequestAutenticada, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(cancelacionSchema)) b: z.infer<typeof cancelacionSchema>) {
    try {
      const r = await this.cancelar.ejecutar({ ordenId: id, actorId: actor(req), motivo: b.motivo });
      return { numero: r.numero, estado: 'cancelled', unidades_restituidas: r.unidadesRestituidas };
    } catch (e) {
      mapearError(e);
    }
  }

  /** A6: corrección del código de seguimiento de una orden despachada. */
  @Post(':id/tracking')
  @HttpCode(200)
  async tracking(@Req() req: RequestAutenticada, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(trackingSchema)) b: z.infer<typeof trackingSchema>) {
    try {
      const r = await this.corregir.ejecutar({ ordenId: id, actorId: actor(req), tracking: b.tracking_code, motivo: b.motivo });
      return { numero: r.numero, tracking_code: r.tracking };
    } catch (e) {
      mapearError(e);
    }
  }
}
