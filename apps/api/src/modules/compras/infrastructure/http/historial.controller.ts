import { Controller, Get, Header, HttpException, Param, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { DescargarComprobanteResumen, VerComprobanteDelPedido, VerHistorial } from '../../application/ver-historial';
import { VerSeguimientoPedido } from '../../application/ver-seguimiento-pedido';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { FiltroHistorialSchema, FiltroHistorialDto } from './esquemas';
import {
  OrdenNoEncontrada,
  OrdenSinComprobante,
  PedidoNoDespachado,
  PedidoSinTracking,
  RangoDeFechasInvalido,
  ProveedorLogisticoNoDisponible,
} from '../../domain/errores';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapearError(error: unknown): never {
  if (error instanceof OrdenNoEncontrada || error instanceof OrdenSinComprobante) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  if (error instanceof RangoDeFechasInvalido) {
    throw new HttpException({ title: 'Datos inválidos', detail: error.message }, 422);
  }
  if (error instanceof PedidoSinTracking || error instanceof PedidoNoDespachado) {
    throw new HttpException({ title: 'Conflicto', detail: error.message }, 409);
  }
  if (error instanceof ProveedorLogisticoNoDisponible) {
    throw new HttpException({ title: 'Servicio no disponible', detail: error.message }, 503);
  }
  throw error;
}

@Controller('pedidos')
@UseGuards(AuthGuard)
export class HistorialController {
  constructor(
    private readonly verHistorial: VerHistorial,
    private readonly verSeguimiento: VerSeguimientoPedido,
    private readonly verComprobante: VerComprobanteDelPedido,
    private readonly descargarResumen: DescargarComprobanteResumen,
  ) {}

  @Get()
  async listar(
    @Req() req: RequestAutenticada,
    @Query(new ZodValidationPipe(FiltroHistorialSchema)) filtro: FiltroHistorialDto,
  ) {
    try {
      return await this.verHistorial.ejecutar(req.autenticado!.id, filtro);
    } catch (error) {
      mapearError(error);
    }
  }

  /** CU-13 RNF-02: enlace firmado y temporal al comprobante propio. */
  @Get(':id/comprobante')
  async comprobante(@Req() req: RequestAutenticada, @Param('id') pedidoId: string) {
    if (!UUID_RE.test(pedidoId)) mapearError(new OrdenNoEncontrada());
    try {
      const r = await this.verComprobante.ejecutar(req.autenticado!.id, pedidoId);
      return { url: r.url, expira_en_segundos: r.expiraEnSegundos };
    } catch (error) {
      mapearError(error);
    }
  }

  /** CU-13 A4: comprobante resumen de la compra en PDF. */
  @Get(':id/resumen-pdf')
  @Header('Content-Type', 'application/pdf')
  @Header('Cache-Control', 'private, no-store')
  async resumenPdf(@Req() req: RequestAutenticada, @Param('id') pedidoId: string): Promise<StreamableFile> {
    if (!UUID_RE.test(pedidoId)) mapearError(new OrdenNoEncontrada());
    try {
      const r = await this.descargarResumen.ejecutar(req.autenticado!.id, pedidoId);
      return new StreamableFile(r.pdf, { disposition: `attachment; filename="acalud-compra-${r.numero.replace(/[^\w-]/g, '')}.pdf"` });
    } catch (error) {
      mapearError(error);
    }
  }

  @Get(':id')
  async detalle(
    @Req() req: RequestAutenticada,
    @Param('id') pedidoId: string,
  ) {
    try {
      return await this.verHistorial.detalle(req.autenticado!.id, pedidoId);
    } catch (error) {
      mapearError(error);
    }
  }

  // CU-13: RNF-009 — el código de tracking no va en la URL, se resuelve server-side desde order_id.
  @Get(':id/tracking')
  async tracking(@Req() req: RequestAutenticada, @Param('id') pedidoId: string) {
    try {
      const seguimiento = await this.verSeguimiento.ejecutar(req.autenticado!.id, pedidoId);
      return {
        estado_actual: seguimiento.estadoActual,
        eventos: seguimiento.eventos.map((e) => ({
          estado: e.estado,
          ubicacion: e.ubicacion,
          descripcion: e.descripcion,
          fecha: e.fecha,
        })),
        fecha_estimada_entrega: seguimiento.fechaEstimadaEntrega,
        direccion_entrega: seguimiento.direccionEntrega,
        ultima_actualizacion: seguimiento.ultimaActualizacion,
        desde_cache: seguimiento.desdeCache,
      };
    } catch (error) {
      mapearError(error);
    }
  }
}
