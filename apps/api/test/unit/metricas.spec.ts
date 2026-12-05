import { describe, expect, it } from 'vitest';
import { hojasMetricas } from '../../src/modules/metricas/application/exportar-metricas';
import { VerMetricasComerciales } from '../../src/modules/metricas/application/ver-metricas';
import { MetricasNoDisponibles, RangoDeFechasInvalido } from '../../src/modules/metricas/domain/errores';
import {
  celdaSegura,
  costoDeVentas,
  diasDeCobertura,
  diasDelRango,
  type FiltroMetricas,
  margenPorEditorial,
  margenPorProducto,
  margenTotal,
  porcentaje,
  rangoPorDefecto,
  stockCritico,
  validarRango,
  type VentaProducto,
} from '../../src/modules/metricas/domain/metricas';
import type { MetricasRepository, UnidadDeTrabajoMetricas } from '../../src/modules/metricas/domain/ports/metricas.repository';

const venta = (v: Partial<VentaProducto>): VentaProducto => ({
  productoId: 'p',
  titulo: 'Juego',
  sku: null,
  editorialId: 'e1',
  editorial: 'Factor',
  propia: false,
  margenReferencialPct: null,
  unidades: 1,
  ventas: 10000,
  descuentoVolumen: 0,
  costoPromedio: null,
  ...v,
});

describe('CU-36 · período (paso 3, A5)', () => {
  it('V30: por defecto los últimos 30 días en hora argentina', () => {
    expect(rangoPorDefecto(new Date('2026-12-05T02:00:00Z'))).toEqual({ desde: '2026-11-05', hasta: '2026-12-04' }); // 23 h del 4 en Buenos Aires
    expect(diasDelRango('2026-11-05', '2026-12-04')).toBe(30);
  });
  it('A5: desde posterior a hasta, con el texto del CU', () => {
    expect(validarRango('2026-03-10', '2026-03-01')).toBe('La fecha inicial no puede ser posterior a la fecha final.');
    expect(validarRango('2026-03-01', '2026-03-01')).toBeNull();
  });
});

describe('CU-36 · margen (RN-36.2, A3, V32)', () => {
  it('costo real por promedio ponderado; estimado como margen sobre venta; sin dato', () => {
    expect(costoDeVentas({ unidades: 2, ventas: 18000, costoPromedio: 5000, margenReferencialPct: 40 })).toEqual({ costo: 10000, origen: 'real' });
    expect(costoDeVentas({ unidades: 1, ventas: 10000, costoPromedio: null, margenReferencialPct: 40 })).toEqual({ costo: 6000, origen: 'estimado' });
    expect(costoDeVentas({ unidades: 1, ventas: 10000, costoPromedio: null, margenReferencialPct: null })).toEqual({ costo: null, origen: 'sin_dato' });
  });
  it('A2: porcentaje N/D (null) cuando el denominador es cero', () => {
    expect(porcentaje(1, 0)).toBeNull();
    expect(porcentaje(12000, 28000)).toBe(42.86);
  });
  it('por editorial: suma lo que tiene costo, desvío en puntos contra el margen referencial, marcas de estimado y sin dato', () => {
    const productos = [
      venta({ productoId: 'a', unidades: 2, ventas: 18000, costoPromedio: 5000, margenReferencialPct: 40 }),
      venta({ productoId: 'b', ventas: 10000, margenReferencialPct: 40 }),
      venta({ productoId: 'c', editorialId: 'e2', editorial: 'Acalud', propia: true, ventas: 5000 }),
    ].map(margenPorProducto);
    expect(margenPorEditorial(productos)).toEqual([
      { editorialId: 'e1', editorial: 'Factor', propia: false, unidades: 3, ventas: 28000, costo: 16000, margen: 12000, margenPct: 42.86, margenReferencialPct: 40, desvioPp: 2.86, conEstimados: true, conSinDato: false },
      { editorialId: 'e2', editorial: 'Acalud', propia: true, unidades: 1, ventas: 5000, costo: 0, margen: 0, margenPct: null, margenReferencialPct: null, desvioPp: null, conEstimados: false, conSinDato: true },
    ]);
    expect(margenTotal(productos)).toEqual({ monto: 12000, pct: 42.86, estimados: 1, sinDato: 1 });
  });
});

describe('CU-36 · reposición (V31, V34)', () => {
  it('stock crítico: en cero o por debajo del umbral', () => {
    expect(stockCritico(0, 0)).toBe(true);
    expect(stockCritico(4, 5)).toBe(true);
    expect(stockCritico(5, 5)).toBe(false);
  });
  it('días de cobertura: stock ÷ venta diaria del período; sin ventas → null', () => {
    expect(diasDeCobertura(3, 2, 30)).toBe(45);
    expect(diasDeCobertura(10, 3, 7)).toBe(23.3);
    expect(diasDeCobertura(10, 0, 30)).toBeNull();
  });
});

describe('CU-36 · casos de uso', () => {
  const filtro: FiltroMetricas = { desde: '2026-11-01', hasta: '2026-11-30', umbralStock: 5 };
  const repoVacio: MetricasRepository = {
    ventasPorProducto: async () => [],
    resumenOrdenes: async () => ({ ordenes: 0, totalConEnvio: 0, envio: 0, pendientes: 0, canceladas: 0 }),
    stockBajo: async () => [],
    cartera: async () => ({ porEstado: {}, cobradoPeriodo: 0, cobradoAcumulado: 0, recurrenteMensual: 0, cotizacionesEmitidas: 0, cotizacionesAprobadas: 0, alertas: [] }),
    flota: async () => ({ porUbicacion: {}, porCondicion: {}, copiasActivas: 0, inversion: 0, ticketsAbiertos: 0, cargosRecupero: 0 }),
    nombres: async () => ({ editorial: null, producto: null }),
  };
  const uow = (repo: MetricasRepository): UnidadDeTrabajoMetricas => ({ lectura: (fn) => fn(repo), auditarExportacion: async () => undefined });

  it('A2: sin movimientos, montos en 0 y porcentajes N/D', async () => {
    const t = await new VerMetricasComerciales(uow(repoVacio)).ejecutar(filtro);
    expect(t.kpis.margen.pct).toBeNull();
    expect(t.kpis.conversionB2b.pct).toBeNull();
    expect(t.flota.tasaTicketsPct).toBeNull();
    expect(t.kpis.ingresosB2c.totalConEnvio).toBe(0);
  });
  it('A5 antes de consultar; A6: un error o timeout de la base se informa como métricas no disponibles', async () => {
    await expect(new VerMetricasComerciales(uow(repoVacio)).ejecutar({ ...filtro, desde: '2026-12-01' })).rejects.toBeInstanceOf(RangoDeFechasInvalido);
    const caido: UnidadDeTrabajoMetricas = { lectura: async () => Promise.reject(new Error('canceling statement due to statement timeout')), auditarExportacion: async () => undefined };
    await expect(new VerMetricasComerciales(caido).ejecutar(filtro)).rejects.toThrow('No pudimos consolidar las métricas comerciales en este momento. Probá con un rango temporal más acotado');
    await expect(new VerMetricasComerciales(caido).ejecutar(filtro)).rejects.toBeInstanceOf(MetricasNoDisponibles);
  });
  it('A4: la planilla neutraliza fórmulas y muestra N/D', async () => {
    const t = await new VerMetricasComerciales(uow({ ...repoVacio, ventasPorProducto: async () => [venta({ titulo: '=HYPERLINK("x")' })] })).ejecutar(filtro);
    const hojas = hojasMetricas(t, [{ campo: 'Juego', valor: '+malicioso' }], new Date('2026-12-05T12:00:00Z'));
    expect(hojas.map((h) => h.nombre)).toEqual(['Resumen', 'Por_Editorial', 'Por_Producto', 'Alertas_Stock', 'Cartera_B2B', 'Flota']);
    expect(hojas[2]!.filas[0]![0]).toBe(`'=HYPERLINK("x")`);
    expect(hojas[0]!.filas).toContainEqual(['Filtro · Juego', "'+malicioso"]);
    expect(hojas[0]!.filas).toContainEqual(['Margen bruto B2C (%)', 'N/D']);
    expect(celdaSegura('@x')).toBe("'@x");
  });
});
