import { Body, Controller, Get, HttpCode, HttpException, Param, ParseUUIDPipe, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import {
  CancelarCompra,
  DarDeBajaEjemplar,
  ReasignarAComodato,
  ReasignarARetail,
  RecibirCompra,
  RegistrarCompra,
  type ResultadoRecepcion,
  VerCompraAdmin,
  VerComprasAdmin,
  VerFlota,
  VerStockSegregado,
} from '../../application/inventario-admin';
import {
  CompraNoEncontrada,
  CompraNoPendiente,
  diferenciaUnidades,
  DistribucionInvalida,
  EditorialNoDisponibleParaCompra,
  EjemplarNoMovible,
  ElementoDeInventarioNoEncontrado,
  StockB2CInsuficiente,
  ProductoSinSkuParaComodato,
  ProductosFueraDeEditorial,
} from '../../domain/errores';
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

/** Paso 6 / A4: una línea del lote con RN-10 (asignación exacta) y el detalle de la diferencia. */
const itemSchema = z.object({
  producto_id: z.string().uuid(),
  cantidad: z.number().int('La cantidad debe ser un número entero.').min(1, 'La cantidad total debe ser mayor a 0.').max(100000),
  retail: z.number().int().min(0, 'Las unidades para stock B2C no pueden ser negativas.').max(100000),
  comodato: z.number().int().min(0, 'Las unidades para comodato no pueden ser negativas.').max(100000),
  costo_unitario: z
    .number({ message: 'Ingresá el costo unitario.' })
    .min(0, 'El costo unitario no puede ser negativo.')
    .max(9_999_999_999.99)
    .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'El costo admite como máximo dos decimales.'),
});

const compraSchema = z.object({
  editorial_id: z.string({ message: 'Elegí la editorial proveedora.' }).uuid('Elegí la editorial proveedora.'),
  factura: z.string().trim().max(80, 'El número de factura o remito admite hasta 80 caracteres.').nullish(),
  fecha: z.string().regex(FECHA_RE, 'Fecha inválida (AAAA-MM-DD).').nullish(),
  notas: z.string().trim().max(2000).nullish(),
  items: z
    .array(itemSchema)
    .min(1, 'Agregá al menos un juego al lote.')
    .max(200)
    .superRefine((items, ctx) => {
      const vistos = new Set<string>();
      items.forEach((i, n) => {
        if (vistos.has(i.producto_id)) {
          ctx.addIssue({ code: 'custom', path: [n, 'producto_id'], message: `Línea ${n + 1}: el juego ya está cargado en este lote.` });
        }
        vistos.add(i.producto_id);
        const suma = i.retail + i.comodato;
        if (suma !== i.cantidad) {
          const dif = i.cantidad - suma;
          ctx.addIssue({
            code: 'custom',
            path: [n, 'retail'],
            message: `Línea ${n + 1}: la asignación suma ${suma} y la cantidad total es ${i.cantidad} (${diferenciaUnidades(dif)}).`,
          });
        }
      });
    }),
  recibir_ahora: z.boolean().default(false),
});

const recepcionSchema = z.object({
  distribucion: z
    .array(z.object({ producto_id: z.string().uuid(), retail: z.number().int().min(0), comodato: z.number().int().min(0) }))
    .min(1)
    .max(200)
    .optional(),
});

const cancelacionSchema = z.object({
  motivo: z.string({ message: 'Ingresá el motivo de la cancelación.' }).trim().min(1, 'Ingresá el motivo de la cancelación.').max(2000),
});

/** A5: tienda → flota. */
const aComodatoSchema = z.object({
  producto_id: z.string().uuid(),
  cantidad: z.number().int('La cantidad debe ser un número entero.').min(1, 'Indicá cuántas unidades trasladar.').max(10000),
});
/** A5: baja con motivo obligatorio. */
const bajaSchema = z.object({
  motivo: z.string({ message: 'Ingresá el motivo de la baja.' }).trim().min(1, 'Ingresá el motivo de la baja.').max(2000),
});

const aRecepcionJson = (r: ResultadoRecepcion) => ({
  numero: r.numero,
  unidades_b2c: r.unidadesB2C,
  ejemplares: r.ejemplares,
  codigos: r.codigos,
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
  if (error instanceof ElementoDeInventarioNoEncontrado) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof StockB2CInsuficiente || error instanceof EjemplarNoMovible) {
    throw new HttpException({ title: 'Conflicto', detail: error.message }, 409); // A5 / RN-31.3 / RN-31.4
  }
  if (error instanceof CompraNoPendiente) throw new HttpException({ title: 'Conflicto', detail: error.message }, 409); // A3 / RN-31.2
  if (
    error instanceof EditorialNoDisponibleParaCompra ||
    error instanceof ProductosFueraDeEditorial ||
    error instanceof ProductoSinSkuParaComodato ||
    error instanceof DistribucionInvalida
  ) {
    throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422); // A4
  }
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
    private readonly registrar: RegistrarCompra,
    private readonly recibir: RecibirCompra,
    private readonly cancelar: CancelarCompra,
    private readonly aComodato: ReasignarAComodato,
    private readonly aRetail: ReasignarARetail,
    private readonly baja: DarDeBajaEjemplar,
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

  /** Pasos 4–10 (A2 "Guardar como Pendiente", A4): alta del lote; con recibir_ahora, recepción física. */
  @Post('compras')
  @HttpCode(201)
  async registrarCompra(@Req() req: RequestAutenticada, @Body(new ZodValidationPipe(compraSchema)) b: z.infer<typeof compraSchema>) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      const r = await this.registrar.ejecutar({
        adminId: req.autenticado.id,
        editorialId: b.editorial_id,
        factura: b.factura || null,
        fecha: b.fecha ?? null,
        notas: b.notas || null,
        items: b.items.map((i) => ({ productoId: i.producto_id, cantidad: i.cantidad, retail: i.retail, comodato: i.comodato, costoUnitario: i.costo_unitario })),
        recibirAhora: b.recibir_ahora,
      });
      return { compra_id: r.compraId, numero: r.numero, recepcion: r.recepcion && aRecepcionJson(r.recepcion) };
    } catch (e) {
      mapearErrorInventario(e);
    }
  }

  /** A2: "Confirmar Recepción Física" de una compra pendiente (con ajuste opcional de la distribución). */
  @Post('compras/:id/recepcion')
  @HttpCode(200)
  async recibirCompra(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body(new ZodValidationPipe(recepcionSchema)) b: z.infer<typeof recepcionSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      const r = await this.recibir.ejecutar({
        compraId: id,
        adminId: req.autenticado.id,
        distribucion: b.distribucion?.map((d) => ({ productoId: d.producto_id, retail: d.retail, comodato: d.comodato })) ?? null,
      });
      return aRecepcionJson(r);
    } catch (e) {
      mapearErrorInventario(e);
    }
  }

  /** A3: cancelar una compra pendiente (motivo obligatorio). */
  @Post('compras/:id/cancelacion')
  @HttpCode(200)
  async cancelarCompra(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body(new ZodValidationPipe(cancelacionSchema)) b: z.infer<typeof cancelacionSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      return await this.cancelar.ejecutar({ compraId: id, adminId: req.autenticado.id, motivo: b.motivo });
    } catch (e) {
      mapearErrorInventario(e);
    }
  }

  /** A5: mover unidades del stock B2C a la flota en comodato. */
  @Post('reasignaciones/a-comodato')
  @HttpCode(201)
  async reasignarAComodato(@Req() req: RequestAutenticada, @Body(new ZodValidationPipe(aComodatoSchema)) b: z.infer<typeof aComodatoSchema>) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      return await this.aComodato.ejecutar({ productoId: b.producto_id, cantidad: b.cantidad, adminId: req.autenticado.id });
    } catch (e) {
      mapearErrorInventario(e);
    }
  }

  /** A5: devolver al stock B2C un ejemplar sin uso. */
  @Post('flota/:copia_id/a-stock')
  @HttpCode(200)
  async reasignarARetail(@Req() req: RequestAutenticada, @Param('copia_id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) copiaId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      return await this.aRetail.ejecutar({ copiaId, adminId: req.autenticado.id });
    } catch (e) {
      mapearErrorInventario(e);
    }
  }

  /** A5: baja definitiva de un ejemplar irrecuperable (motivo obligatorio). */
  @Post('flota/:copia_id/baja')
  @HttpCode(200)
  async darDeBaja(
    @Req() req: RequestAutenticada,
    @Param('copia_id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) copiaId: string,
    @Body(new ZodValidationPipe(bajaSchema)) b: z.infer<typeof bajaSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      return await this.baja.ejecutar({ copiaId, adminId: req.autenticado.id, motivo: b.motivo });
    } catch (e) {
      mapearErrorInventario(e);
    }
  }
}
