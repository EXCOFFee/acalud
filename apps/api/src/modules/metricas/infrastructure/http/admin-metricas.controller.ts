import { Controller, Get, HttpException, Query, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { ExportarMetricas } from '../../application/exportar-metricas';
import { type TableroMetricas, VerMetricasComerciales } from '../../application/ver-metricas';
import { MetricasNoDisponibles, RangoDeFechasInvalido } from '../../domain/errores';
import { ESTADOS_SUSCRIPCION, type FiltroEditorial, type FiltroMetricas, MENSAJE_RANGO_INVALIDO, rangoPorDefecto, UMBRAL_STOCK_DEFECTO } from '../../domain/metricas';

export const PROBLEMA_RANGO_INVALIDO = 'urn:acalud:problema:rango-fechas-invalido';
export const PROBLEMA_METRICAS_NO_DISPONIBLES = 'urn:acalud:problema:metricas-no-disponibles';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fecha = z
  .string()
  .regex(FECHA, 'Usá el formato AAAA-MM-DD.')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), 'La fecha no existe.');

const tableroSchema = z.object({
  desde: fecha.optional(),
  hasta: fecha.optional(),
  /** Una editorial (uuid), toda la marca propia ("propia") o todas las aliadas ("aliadas"). */
  editorial: z.union([z.literal('propia'), z.literal('aliadas'), z.string().uuid()]).optional(),
  producto_id: z.string().uuid().optional(),
  gestion: z.enum(['estatal', 'privada']).optional(),
  estado_suscripcion: z.enum(ESTADOS_SUSCRIPCION).optional(),
  umbral: z.coerce.number().int().min(0, 'El umbral no puede ser negativo.').max(10000).default(UMBRAL_STOCK_DEFECTO),
});
const exportarSchema = tableroSchema.extend({ formato: z.enum(['xlsx', 'csv'], { message: 'Elegí el formato: Excel o CSV.' }) });

function filtro(q: z.infer<typeof tableroSchema>): FiltroMetricas {
  const defecto = rangoPorDefecto(new Date()); // paso 3 (V30)
  const editorial: FiltroEditorial | undefined = q.editorial === undefined ? undefined : q.editorial === 'propia' || q.editorial === 'aliadas' ? { tipo: q.editorial } : { tipo: 'una', id: q.editorial };
  return {
    desde: q.desde ?? (q.hasta !== undefined && q.hasta < defecto.desde ? q.hasta : defecto.desde),
    hasta: q.hasta ?? (q.desde !== undefined && q.desde > defecto.hasta ? q.desde : defecto.hasta),
    editorial,
    productoId: q.producto_id,
    gestion: q.gestion,
    estadoSuscripcion: q.estado_suscripcion,
    umbralStock: q.umbral,
  };
}

function mapearError(e: unknown): never {
  if (e instanceof RangoDeFechasInvalido) {
    throw new HttpException({ type: PROBLEMA_RANGO_INVALIDO, title: 'Rango de fechas inválido', detail: e.message, errores: [{ campo: 'desde', mensaje: MENSAJE_RANGO_INVALIDO }] }, 422); // A5
  }
  if (e instanceof MetricasNoDisponibles) throw new HttpException({ type: PROBLEMA_METRICAS_NO_DISPONIBLES, title: 'Métricas no disponibles', detail: e.message }, 503); // A6
  throw e;
}

/** Respuesta en snake_case (contrato OpenAPI). */
function serializar(d: TableroMetricas) {
  const k = d.kpis;
  return {
    periodo: d.periodo,
    kpis: {
      ingresos_b2c: { ordenes: k.ingresosB2c.ordenes, total_con_envio: k.ingresosB2c.totalConEnvio, envio: k.ingresosB2c.envio, neto_productos: k.ingresosB2c.netoProductos },
      unidades: k.unidades,
      descuentos_volumen: k.descuentosVolumen,
      margen: { monto: k.margen.monto, pct: k.margen.pct, productos_estimados: k.margen.productosEstimados, productos_sin_dato: k.margen.productosSinDato },
      ingresos_b2b: { cobrado: k.ingresosB2b.cobrado, recurrente_mensual: k.ingresosB2b.recurrenteMensual },
      conversion_b2b: { emitidas: k.conversionB2b.emitidas, aprobadas: k.conversionB2b.aprobadas, pct: k.conversionB2b.pct },
      ordenes_no_confirmadas: k.ordenesNoConfirmadas,
    },
    editoriales: d.editoriales.map((e) => ({
      id: e.editorialId,
      nombre: e.editorial,
      propia: e.propia,
      unidades: e.unidades,
      ventas: e.ventas,
      costo: e.costo,
      margen: e.margen,
      margen_pct: e.margenPct,
      margen_referencial_pct: e.margenReferencialPct,
      desvio_pp: e.desvioPp,
      con_estimados: e.conEstimados,
      con_sin_dato: e.conSinDato,
    })),
    productos: d.productos.map((p) => ({
      id: p.productoId,
      titulo: p.titulo,
      sku: p.sku,
      editorial: p.editorial,
      unidades: p.unidades,
      ventas: p.ventas,
      descuento_volumen: p.descuentoVolumen,
      costo: p.costo,
      margen: p.margen,
      margen_pct: p.margenPct,
      origen_costo: p.origenCosto,
    })),
    alertas_stock: {
      umbral: d.alertasStock.umbral,
      datos: d.alertasStock.datos.map((a) => ({ id: a.productoId, titulo: a.titulo, sku: a.sku, editorial: a.editorial, stock: a.stock, ultimo_costo: a.ultimoCosto, vendidas_periodo: a.vendidasEnPeriodo, cobertura_dias: a.coberturaDias })),
    },
    cartera: {
      por_estado: d.cartera.porEstado,
      alertas: d.cartera.alertas.map((a) => ({ id: a.id, numero_presupuesto: a.numeroPresupuesto, institucion: a.institucion, estado: a.estado, proximo_vencimiento: a.proximoVencimiento, precio: a.precio, ciclo: a.ciclo })),
    },
    flota: {
      por_ubicacion: d.flota.porUbicacion,
      por_condicion: d.flota.porCondicion,
      copias_activas: d.flota.copiasActivas,
      inversion: d.flota.inversion,
      ingresos_b2b_acumulados: d.flota.ingresosB2bAcumulados,
      tickets_abiertos: d.flota.ticketsAbiertos,
      tasa_tickets_pct: d.flota.tasaTicketsPct,
      cargos_recupero: d.flota.cargosRecupero,
    },
  };
}

/** CU-36 (v2) · Métricas Comerciales Internas (Backoffice). Solo lectura salvo la auditoría de A4. */
@Controller('admin/metricas')
@UseGuards(AuthGuard, AdminGuard)
export class AdminMetricasController {
  constructor(
    private readonly tablero: VerMetricasComerciales,
    private readonly exportar: ExportarMetricas,
  ) {}

  /** Pasos 3–7: tablero ejecutivo con los filtros aplicados. */
  @Get()
  async ver(@Query(new ZodValidationPipe(tableroSchema)) q: z.infer<typeof tableroSchema>) {
    try {
      return serializar(await this.tablero.ejecutar(filtro(q)));
    } catch (e) {
      mapearError(e);
    }
  }

  /** A4: descarga del resumen comercial (.xlsx / .csv), auditada. */
  @Get('exportar')
  async exportarResumen(@Req() req: RequestAutenticada, @Res() res: Response, @Query(new ZodValidationPipe(exportarSchema)) q: z.infer<typeof exportarSchema>): Promise<void> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      const r = await this.exportar.ejecutar({ filtro: filtro(q), formato: q.formato, actorId: req.autenticado.id });
      res.set('Content-Type', r.contentType).set('Content-Disposition', `attachment; filename="${r.nombre}"`).set('Cache-Control', 'no-store').send(r.archivo);
    } catch (e) {
      mapearError(e);
    }
  }
}
