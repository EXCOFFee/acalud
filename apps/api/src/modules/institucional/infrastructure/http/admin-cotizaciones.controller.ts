import { Controller, Get, HttpException, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { VerBandejaCotizaciones, VerCotizacionAdmin } from '../../application/presupuestos';
import { CotizacionNoEncontrada } from '../../domain/errores';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Query de la bandeja (CU-33 paso 3). */
const bandejaSchema = z.object({
  estado: z.enum(['requested', 'sent', 'approved', 'rejected', 'expired']).optional(),
  institucion: z.string().trim().min(1).max(100).optional(),
  desde: z.string().regex(FECHA_RE, 'Fecha inválida (AAAA-MM-DD).').optional(),
  hasta: z.string().regex(FECHA_RE, 'Fecha inválida (AAAA-MM-DD).').optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(100).default(20),
});
type BandejaQuery = z.infer<typeof bandejaSchema>;

function mapearError(error: unknown): never {
  if (error instanceof CotizacionNoEncontrada) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  throw error;
}

/** CU-33 (v2) · Cotizaciones y Presupuestos B2B del Backoffice (solo admin: paso 2 / A1). */
@Controller('admin/cotizaciones')
@UseGuards(AuthGuard, AdminGuard)
export class AdminCotizacionesController {
  constructor(
    private readonly verBandeja: VerBandejaCotizaciones,
    private readonly verCotizacion: VerCotizacionAdmin,
  ) {}

  @Get()
  async listar(@Query(new ZodValidationPipe(bandejaSchema)) q: BandejaQuery) {
    const { filas, total } = await this.verBandeja.ejecutar({
      estado: q.estado ?? null,
      institucion: q.institucion ?? null,
      desde: q.desde ?? null,
      hasta: q.hasta ?? null,
      pagina: q.pagina,
      tamanio: q.tamanio,
    });
    return {
      datos: filas.map((f) => ({
        id: f.id,
        numero: f.numero,
        institucion: f.institucion,
        estado: f.estado,
        solicitada_en: f.solicitadaEn.toISOString(),
        ciclo: f.ciclo,
        juegos: f.juegos,
        precio: f.precio,
        valida_hasta: f.validaHasta,
      })),
      paginacion: { pagina: q.pagina, tamanio: q.tamanio, total },
    };
  }

  @Get(':id')
  async detalle(@Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    try {
      const d = await this.verCotizacion.ejecutar(id);
      return {
        id: d.id,
        numero: d.numero,
        estado: d.estado,
        solicitada_en: d.solicitadaEn.toISOString(),
        institucion: {
          id: d.institucion.id,
          razon_social: d.institucion.razonSocial,
          cuit: d.institucion.cuit,
          tipo_gestion: d.institucion.tipoGestion,
          niveles: d.institucion.niveles,
          domicilio: d.institucion.domicilio,
          email: d.institucion.email,
          entidad_facturacion: d.institucion.entidadFacturacion,
        },
        encargado: d.encargado,
        paquete_base: d.paqueteBase && {
          id: d.paqueteBase.id,
          nombre: d.paqueteBase.nombre,
          precio_mensual_orientativo: d.paqueteBase.precioMensual,
          precio_anual_orientativo: d.paqueteBase.precioAnual,
          jornadas_incluidas: d.paqueteBase.jornadasIncluidas,
        },
        ciclo: d.ciclo,
        jornadas: d.jornadas,
        precio: d.precio,
        valida_hasta: d.validaHasta,
        notas: d.notas,
        tiene_pdf: d.tienePdf,
        items: d.items.map((i) => ({
          producto_id: i.productoId,
          titulo: i.titulo,
          sku: i.sku,
          cantidad: i.cantidad,
          activo: i.activo,
          disponibles_deposito: i.disponiblesDeposito,
          stock_minorista: i.stockMinorista,
        })),
      };
    } catch (e) {
      mapearError(e);
    }
  }
}
