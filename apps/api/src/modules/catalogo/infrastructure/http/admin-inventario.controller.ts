import { Controller, Get, HttpException, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { VerCompraAdmin, VerComprasAdmin, VerFlota, VerStockSegregado } from '../../application/inventario-admin';
import { CompraNoEncontrada } from '../../domain/errores';
import type { CompraDetalle, CompraFila } from '../../domain/ports/inventario-admin.repository';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const paginacion = {
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(100).default(20),
};

const comprasSchema = z.object({
  editorial_id: z.string().uuid().optional(),
  estado: z.enum(['ordered', 'received', 'cancelled']).optional(),
  desde: z.string().regex(FECHA_RE, 'Fecha inválida (AAAA-MM-DD).').optional(),
  hasta: z.string().regex(FECHA_RE, 'Fecha inválida (AAAA-MM-DD).').optional(),
  ...paginacion,
});
const stockSchema = z.object({ q: z.string().trim().min(1).max(100).optional(), editorial_id: z.string().uuid().optional() });
const flotaSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  condicion: z.enum(['intact', 'incomplete', 'damaged', 'retired']).optional(),
  ubicacion: z
    .enum(['warehouse', 'assigned_to_school', 'on_loan', 'in_maintenance', 'pending_retrieval', 'lost', 'transferred_to_retail'])
    .optional(),
  ...paginacion,
});

export const aCompraJson = (c: CompraFila) => ({
  id: c.id,
  numero: c.numero,
  editorial: c.editorial,
  fecha: c.fecha,
  factura: c.factura,
  estado: c.estado,
  total: c.total,
  unidades: c.unidades,
});

export const aCompraDetalleJson = (c: CompraDetalle) => ({
  ...aCompraJson(c),
  editorial_id: c.editorialId,
  marca_propia: c.marcaPropia,
  notas: c.notas,
  registrada_por: c.registradaPor,
  items: c.items.map((i) => ({
    producto_id: i.productoId,
    titulo: i.titulo,
    sku: i.sku,
    cantidad: i.cantidad,
    retail: i.retail,
    comodato: i.comodato,
    costo_unitario: i.costoUnitario,
    subtotal: i.subtotal,
  })),
  codigos: c.codigos.map((x) => ({ producto_id: x.productoId, codigo: x.codigo })),
});

export function mapearErrorInventario(error: unknown): never {
  if (error instanceof CompraNoEncontrada) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  throw error;
}

/** CU-31 (v2) · Inventario y Compras a Editoriales (Backoffice, solo admin: paso 2 / A1). */
@Controller('admin/inventario')
@UseGuards(AuthGuard, AdminGuard)
export class AdminInventarioController {
  constructor(
    private readonly verCompras: VerComprasAdmin,
    private readonly verCompra: VerCompraAdmin,
    private readonly verStock: VerStockSegregado,
    private readonly verFlota: VerFlota,
  ) {}

  @Get('compras')
  async compras(@Query(new ZodValidationPipe(comprasSchema)) q: z.infer<typeof comprasSchema>) {
    const { filas, total } = await this.verCompras.ejecutar({
      editorialId: q.editorial_id ?? null,
      estado: q.estado ?? null,
      desde: q.desde ?? null,
      hasta: q.hasta ?? null,
      pagina: q.pagina,
      tamanio: q.tamanio,
    });
    return { datos: filas.map(aCompraJson), paginacion: { pagina: q.pagina, tamanio: q.tamanio, total } };
  }

  @Get('compras/:id')
  async compra(@Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    try {
      return aCompraDetalleJson(await this.verCompra.ejecutar(id));
    } catch (e) {
      mapearErrorInventario(e);
    }
  }

  @Get('stock')
  async stock(@Query(new ZodValidationPipe(stockSchema)) q: z.infer<typeof stockSchema>) {
    const filas = await this.verStock.ejecutar({ q: q.q ?? null, editorialId: q.editorial_id ?? null });
    return {
      productos: filas.map((f) => ({
        producto_id: f.productoId,
        titulo: f.titulo,
        sku: f.sku,
        editorial: f.editorial,
        stock_b2c: f.stockB2C,
        en_deposito: f.enDeposito,
        en_escuelas: f.enEscuelas,
        en_mantenimiento: f.enMantenimiento,
        retiro_pendiente: f.retiroPendiente,
      })),
    };
  }

  @Get('flota')
  async flota(@Query(new ZodValidationPipe(flotaSchema)) q: z.infer<typeof flotaSchema>) {
    const { filas, total } = await this.verFlota.ejecutar({
      q: q.q ?? null,
      condicion: q.condicion ?? null,
      ubicacion: q.ubicacion ?? null,
      pagina: q.pagina,
      tamanio: q.tamanio,
    });
    return {
      datos: filas.map((c) => ({
        id: c.id,
        codigo: c.codigo,
        producto_id: c.productoId,
        titulo: c.titulo,
        condicion: c.condicion,
        ubicacion: c.ubicacion,
        adquirida_en: c.adquiridaEn,
        escuela: c.escuela,
        sin_prestamos: c.sinPrestamos,
      })),
      paginacion: { pagina: q.pagina, tamanio: q.tamanio, total },
    };
  }
}
