import { MetricasNoDisponibles, RangoDeFechasInvalido } from '../domain/errores';
import {
  diasDeCobertura,
  diasDelRango,
  type FiltroMetricas,
  hoyArgentina,
  type MargenEditorial,
  type MargenProducto,
  margenPorEditorial,
  margenPorProducto,
  margenTotal,
  porcentaje,
  validarRango,
} from '../domain/metricas';
import type { ResumenFlota, SuscripcionAlerta, UnidadDeTrabajoMetricas } from '../domain/ports/metricas.repository';

export interface AlertaStock {
  productoId: string;
  titulo: string;
  sku: string | null;
  editorial: string | null;
  stock: number;
  ultimoCosto: number | null;
  vendidasEnPeriodo: number;
  coberturaDias: number | null;
}

/** Tablero ejecutivo de CU-36 (paso 4): cuatro bloques de gestión sobre los filtros aplicados. */
export interface TableroMetricas {
  periodo: { desde: string; hasta: string; dias: number };
  kpis: {
    ingresosB2c: { ordenes: number | null; totalConEnvio: number | null; envio: number | null; netoProductos: number };
    unidades: number;
    descuentosVolumen: number;
    margen: { monto: number; pct: number | null; productosEstimados: number; productosSinDato: number };
    ingresosB2b: { cobrado: number; recurrenteMensual: number };
    conversionB2b: { emitidas: number; aprobadas: number; pct: number | null };
    ordenesNoConfirmadas: { pendientes: number; canceladas: number };
  };
  editoriales: MargenEditorial[];
  productos: MargenProducto[];
  alertasStock: { umbral: number; datos: AlertaStock[] };
  cartera: { porEstado: Record<string, number>; alertas: SuscripcionAlerta[] };
  flota: ResumenFlota & { ingresosB2bAcumulados: number; tasaTicketsPct: number | null };
}

/** CU-36 pasos 3–7 (A2, A3, A5, A6) · Consolida las métricas en una transacción de solo lectura. */
export class VerMetricasComerciales {
  constructor(
    private readonly uow: UnidadDeTrabajoMetricas,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  async ejecutar(f: FiltroMetricas): Promise<TableroMetricas> {
    if (validarRango(f.desde, f.hasta)) throw new RangoDeFechasInvalido(); // A5
    const hoy = hoyArgentina(this.reloj());
    let datos;
    try {
      datos = await this.uow.lectura(async (repo) => ({
        ventas: await repo.ventasPorProducto(f),
        ordenes: await repo.resumenOrdenes(f),
        stock: await repo.stockBajo(f),
        cartera: await repo.cartera(f, hoy),
        flota: await repo.flota(f),
      }));
    } catch (e) {
      throw new MetricasNoDisponibles(e); // A6: timeout o error de base de datos
    }

    const dias = diasDelRango(f.desde, f.hasta);
    const productos = datos.ventas.map(margenPorProducto);
    const margen = margenTotal(productos);
    const netoProductos = Math.round(productos.reduce((s, p) => s + p.ventas, 0) * 100) / 100;
    // Con filtro de editorial o producto el envío no se puede imputar a esos juegos: solo se informa lo de las líneas.
    const porProducto = f.editorial !== undefined || f.productoId !== undefined;
    const { cartera, flota } = datos;

    return {
      periodo: { desde: f.desde, hasta: f.hasta, dias },
      kpis: {
        ingresosB2c: {
          ordenes: porProducto ? null : datos.ordenes.ordenes,
          totalConEnvio: porProducto ? null : datos.ordenes.totalConEnvio,
          envio: porProducto ? null : datos.ordenes.envio,
          netoProductos,
        },
        unidades: productos.reduce((s, p) => s + p.unidades, 0),
        descuentosVolumen: Math.round(productos.reduce((s, p) => s + p.descuentoVolumen, 0) * 100) / 100,
        margen: { monto: margen.monto, pct: margen.pct, productosEstimados: margen.estimados, productosSinDato: margen.sinDato },
        ingresosB2b: { cobrado: cartera.cobradoPeriodo, recurrenteMensual: cartera.recurrenteMensual },
        conversionB2b: { emitidas: cartera.cotizacionesEmitidas, aprobadas: cartera.cotizacionesAprobadas, pct: porcentaje(cartera.cotizacionesAprobadas, cartera.cotizacionesEmitidas) },
        ordenesNoConfirmadas: { pendientes: datos.ordenes.pendientes, canceladas: datos.ordenes.canceladas },
      },
      editoriales: margenPorEditorial(productos),
      productos: [...productos].sort((a, b) => b.ventas - a.ventas),
      alertasStock: {
        umbral: f.umbralStock,
        datos: datos.stock.map((s) => ({ ...s, coberturaDias: diasDeCobertura(s.stock, s.vendidasEnPeriodo, dias) })),
      },
      cartera: { porEstado: { ...cartera.porEstado }, alertas: cartera.alertas },
      flota: { ...flota, ingresosB2bAcumulados: cartera.cobradoAcumulado, tasaTicketsPct: porcentaje(flota.ticketsAbiertos, flota.copiasActivas) },
    };
  }
}
