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

  // CU-14: RNF-009 — el código de tracking no va en la URL, se resuelve server-side desde order_id.
  // Siempre responde 200 con el estado interno; la falla del correo se informa dentro de `movimientos` (RN-14.4).
  @Get(':id/tracking')
  async tracking(@Req() req: RequestAutenticada, @Param('id') pedidoId: string) {
    if (!UUID_RE.test(pedidoId)) throw new HttpException({ title: 'No encontrado', detail: 'No encontramos el pedido solicitado.' }, 404);
    try {
      return await this.verSeguimiento.ejecutar(req.autenticado!.id, pedidoId);
    } catch (error) {
      if (error instanceof OrdenNoEncontrada) throw new HttpException({ title: 'No encontrado', detail: 'No encontramos el pedido solicitado.' }, 404);
      mapearError(error);
    }
  }
}
