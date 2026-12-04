import { Controller, Get, HttpException, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { VerComprobanteAdmin, VerFichaSuscripcion, VerSuscripcionesAdmin } from '../../application/admin-suscripciones';
import { PagoSinComprobante, SuscripcionNoEncontrada } from '../../domain/errores';

const ESTADOS = ['pending_payment', 'active', 'past_due', 'cancellation_requested', 'retrieving', 'closed', 'cancelled'] as const;

const listaSchema = z.object({
  estado: z.enum(ESTADOS).optional(),
  institucion: z.string().trim().min(1).max(100).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(100).default(20),
});

export function mapearErrorSuscripciones(error: unknown): never {
  if (error instanceof SuscripcionNoEncontrada || error instanceof PagoSinComprobante) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  throw error;
}

/** CU-34 (v2) · Gestión de Suscripciones, Tickets y Recupero B2B (Backoffice, solo admin: paso 2 / A1). */
@Controller('admin/suscripciones')
@UseGuards(AuthGuard, AdminGuard)
export class AdminSuscripcionesController {
  constructor(
    private readonly lista: VerSuscripcionesAdmin,
    private readonly ficha: VerFichaSuscripcion,
    private readonly comprobante: VerComprobanteAdmin,
  ) {}

  @Get()
  async listar(@Query(new ZodValidationPipe(listaSchema)) q: z.infer<typeof listaSchema>) {
    const { filas, total } = await this.lista.ejecutar({
      estado: q.estado ?? null,
      institucion: q.institucion ?? null,
      pagina: q.pagina,
      tamanio: q.tamanio,
    });
    return {
      datos: filas.map((f) => ({
        id: f.id,
        numero_presupuesto: f.numeroPresupuesto,
        institucion: f.institucion,
        estado: f.estado,
        ciclo: f.ciclo,
        precio: f.precio,
        inicio: f.inicio,
        proximo_vencimiento: f.proximoVencimiento,
        pagos_por_revisar: f.pagosPorRevisar,
        alerta: f.alerta,
      })),
      paginacion: { pagina: q.pagina, tamanio: q.tamanio, total },
    };
  }

  @Get(':id')
  async verFicha(@Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    try {
      const f = await this.ficha.ejecutar(id);
      return {
        id: f.id,
        numero_presupuesto: f.numeroPresupuesto,
        estado: f.estado,
        ciclo: f.ciclo,
        precio: f.precio,
        inicio: f.inicio,
        proximo_vencimiento: f.proximoVencimiento,
        jornadas_incluidas: f.jornadasIncluidas,
        institucion: {
          id: f.institucion.id,
          razon_social: f.institucion.razonSocial,
          cuit: f.institucion.cuit,
          entidad_facturacion: f.institucion.entidadFacturacion,
        },
        pagos: f.pagos.map((p) => ({
          id: p.id,
          periodo_inicio: p.periodoInicio,
          periodo_fin: p.periodoFin,
          importe: p.importe,
          metodo: p.metodo,
          estado: p.estado,
          motivo_rechazo: p.motivoRechazo,
          acreditado_en: p.acreditadoEn?.toISOString() ?? null,
          tiene_comprobante: p.tieneComprobante,
        })),
        items: f.items.map((i) => ({
          producto_id: i.productoId,
          titulo: i.titulo,
          sku: i.sku,
          cantidad: i.cantidad,
          disponibles: i.disponibles.map((d) => ({ id: d.id, codigo: d.codigo, adquirida_en: d.adquiridaEn })),
        })),
        asignados: f.asignados,
      };
    } catch (e) {
      mapearErrorSuscripciones(e);
    }
  }

  @Get(':id/pagos/:pago_id/comprobante')
  async verComprobante(
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Param('pago_id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) pagoId: string,
  ) {
    try {
      const r = await this.comprobante.ejecutar(id, pagoId);
      return { url: r.url, expira_en_segundos: r.expiraEnSegundos };
    } catch (e) {
      mapearErrorSuscripciones(e);
    }
  }
}
