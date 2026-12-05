import ExcelJS from 'exceljs';
import { celdaSegura, type FiltroMetricas, nombreArchivoMetricas } from '../domain/metricas';
import type { UnidadDeTrabajoMetricas } from '../domain/ports/metricas.repository';
import type { TableroMetricas, VerMetricasComerciales } from './ver-metricas';

export type FormatoMetricas = 'xlsx' | 'csv';

const ESTADO_SUSCRIPCION: Record<string, string> = {
  pending_payment: 'Pendiente de pago',
  active: 'Activa',
  past_due: 'En mora',
  cancellation_requested: 'Baja solicitada',
  retrieving: 'En recupero',
  closed: 'Cerrada',
  cancelled: 'Cancelada',
};
const UBICACION: Record<string, string> = {
  warehouse: 'Depósito',
  assigned_to_school: 'En escuelas',
  on_loan: 'En préstamo',
  in_maintenance: 'En mantenimiento',
  pending_retrieval: 'Pendiente de recupero',
  lost: 'Extraviado',
  transferred_to_retail: 'Transferido a venta B2C',
};
const CONDICION: Record<string, string> = { intact: 'Intacto', incomplete: 'Incompleto', damaged: 'Dañado', retired: 'Dado de baja' };
const ORIGEN: Record<string, string> = { real: 'Real (lotes recibidos)', estimado: 'Margen estimado — sin lote de compra registrado', sin_dato: 'Sin costo ni margen referencial' };

type Celda = string | number | null;
interface Hoja {
  nombre: string;
  columnas: { titulo: string; ancho: number }[];
  filas: Celda[][];
}

const t = (v: string | null | undefined): string => celdaSegura(v ?? '');
const nd = (v: number | null): Celda => v ?? 'N/D';

/** A4: contenido de la planilla — detalle por editorial, margen real, reposición y cartera, con los filtros activos. */
export function hojasMetricas(d: TableroMetricas, filtros: { campo: string; valor: string }[], emitido: Date): Hoja[] {
  const k = d.kpis;
  return [
    {
      nombre: 'Resumen',
      columnas: [
        { titulo: 'Indicador', ancho: 46 },
        { titulo: 'Valor', ancho: 40 },
      ],
      filas: [
        ['Emitido', emitido.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })],
        ['Período', `${d.periodo.desde} a ${d.periodo.hasta} (${d.periodo.dias} días)`],
        ...filtros.map((f): Celda[] => [`Filtro · ${f.campo}`, t(f.valor)]),
        ['Ingresos B2C confirmados (con envío)', nd(k.ingresosB2c.totalConEnvio)],
        ['Ingresos B2C netos de productos (sin envío)', k.ingresosB2c.netoProductos],
        ['Órdenes con ingreso', nd(k.ingresosB2c.ordenes)],
        ['Unidades vendidas', k.unidades],
        ['Descuentos por volumen otorgados', k.descuentosVolumen],
        ['Margen bruto B2C', k.margen.monto],
        ['Margen bruto B2C (%)', nd(k.margen.pct)],
        ['Productos con margen estimado', k.margen.productosEstimados],
        ['Productos sin costo ni margen referencial', k.margen.productosSinDato],
        ['Ingresos B2B cobrados', k.ingresosB2b.cobrado],
        ['Recurrente activo (equivalente mensual)', k.ingresosB2b.recurrenteMensual],
        ['Cotizaciones emitidas', k.conversionB2b.emitidas],
        ['Cotizaciones aprobadas', k.conversionB2b.aprobadas],
        ['Tasa de conversión B2B (%)', nd(k.conversionB2b.pct)],
        ['Órdenes pendientes de pago', k.ordenesNoConfirmadas.pendientes],
        ['Órdenes canceladas', k.ordenesNoConfirmadas.canceladas],
      ],
    },
    {
      nombre: 'Por_Editorial',
      columnas: [
        { titulo: 'Editorial', ancho: 30 },
        { titulo: 'Tipo', ancho: 16 },
        { titulo: 'Unidades', ancho: 10 },
        { titulo: 'Ventas', ancho: 14 },
        { titulo: 'Costo', ancho: 14 },
        { titulo: 'Margen', ancho: 14 },
        { titulo: 'Margen (%)', ancho: 11 },
        { titulo: 'Margen referencial (%)', ancho: 20 },
        { titulo: 'Desvío (p.p.)', ancho: 13 },
        { titulo: 'Observación', ancho: 44 },
      ],
      filas: d.editoriales.map((e) => [
        t(e.editorial),
        e.propia ? 'Marca propia' : 'Editorial aliada',
        e.unidades,
        e.ventas,
        e.costo,
        e.margen,
        nd(e.margenPct),
        nd(e.margenReferencialPct),
        nd(e.desvioPp),
        [e.conEstimados ? 'Incluye márgenes estimados' : '', e.conSinDato ? 'Hay juegos sin costo registrado' : ''].filter(Boolean).join(' · '),
      ]),
    },
    {
      nombre: 'Por_Producto',
      columnas: [
        { titulo: 'Juego', ancho: 32 },
        { titulo: 'SKU', ancho: 14 },
        { titulo: 'Editorial', ancho: 26 },
        { titulo: 'Unidades', ancho: 10 },
        { titulo: 'Ventas', ancho: 14 },
        { titulo: 'Descuento por volumen', ancho: 18 },
        { titulo: 'Costo', ancho: 14 },
        { titulo: 'Margen', ancho: 14 },
        { titulo: 'Margen (%)', ancho: 11 },
        { titulo: 'Origen del costo', ancho: 46 },
      ],
      filas: d.productos.map((p) => [t(p.titulo), t(p.sku), t(p.editorial ?? 'Sin editorial'), p.unidades, p.ventas, p.descuentoVolumen, nd(p.costo), nd(p.margen), nd(p.margenPct), ORIGEN[p.origenCosto] ?? p.origenCosto]),
    },
    {
      nombre: 'Alertas_Stock',
      columnas: [
        { titulo: 'Juego', ancho: 32 },
        { titulo: 'SKU', ancho: 14 },
        { titulo: 'Editorial', ancho: 26 },
        { titulo: `Stock (umbral ${d.alertasStock.umbral})`, ancho: 16 },
        { titulo: 'Último costo unitario', ancho: 18 },
        { titulo: 'Vendidas en el período', ancho: 18 },
        { titulo: 'Días de cobertura', ancho: 16 },
      ],
      filas: d.alertasStock.datos.map((a) => [t(a.titulo), t(a.sku), t(a.editorial ?? 'Sin editorial'), a.stock, nd(a.ultimoCosto), a.vendidasEnPeriodo, a.coberturaDias ?? 'Sin ventas en el período']),
    },
    {
      nombre: 'Cartera_B2B',
      columnas: [
        { titulo: 'Institución / Estado', ancho: 36 },
        { titulo: 'Presupuesto', ancho: 12 },
        { titulo: 'Estado', ancho: 20 },
        { titulo: 'Próximo vencimiento', ancho: 18 },
        { titulo: 'Precio acordado', ancho: 16 },
        { titulo: 'Ciclo / Cantidad', ancho: 16 },
      ],
      filas: [
        ...Object.entries(d.cartera.porEstado).map(([estado, n]): Celda[] => [`Total · ${ESTADO_SUSCRIPCION[estado] ?? estado}`, null, null, null, null, n]),
        ...d.cartera.alertas.map((a): Celda[] => [t(a.institucion), a.numeroPresupuesto, ESTADO_SUSCRIPCION[a.estado] ?? a.estado, a.proximoVencimiento, a.precio, a.ciclo === 'annual' ? 'Anual' : 'Mensual']),
      ],
    },
    {
      nombre: 'Flota',
      columnas: [
        { titulo: 'Indicador', ancho: 40 },
        { titulo: 'Valor', ancho: 18 },
      ],
      filas: [
        ...Object.entries(d.flota.porUbicacion).map(([u, n]): Celda[] => [`Ubicación · ${UBICACION[u] ?? u}`, n]),
        ...Object.entries(d.flota.porCondicion).map(([c, n]): Celda[] => [`Condición · ${CONDICION[c] ?? c}`, n]),
        ['Copias activas', d.flota.copiasActivas],
        ['Inversión en flota activa', d.flota.inversion],
        ['Ingresos B2B acumulados', d.flota.ingresosB2bAcumulados],
        ['Tickets de mantenimiento/reposición abiertos', d.flota.ticketsAbiertos],
        ['Tasa de tickets abiertos (%)', nd(d.flota.tasaTicketsPct)],
        ['Cargos de recupero', d.flota.cargosRecupero],
      ],
    },
  ];
}

async function xlsx(hojas: Hoja[], emitido: Date): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Acalud';
  libro.created = emitido;
  for (const h of hojas) {
    const ws = libro.addWorksheet(h.nombre);
    ws.columns = h.columnas.map((c, i) => ({ header: c.titulo, key: `c${i}`, width: c.ancho }));
    for (const f of h.filas) ws.addRow(Object.fromEntries(f.map((v, i) => [`c${i}`, v ?? ''])));
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  }
  return Buffer.from(await libro.xlsx.writeBuffer());
}

const BOM = String.fromCharCode(0xfeff);

/** V36: CSV para Excel en español (Argentina): separador ";", coma decimal y BOM UTF-8; una sección por bloque. */
function csv(hojas: Hoja[]): Buffer {
  const celda = (v: Celda): string => {
    if (v === null) return '';
    const s = typeof v === 'number' ? String(v).replace('.', ',') : v;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const bloques = hojas.map((h) => [h.nombre, h.columnas.map((c) => celda(c.titulo)).join(';'), ...h.filas.map((f) => f.map(celda).join(';'))].join('\r\n'));
  return Buffer.from(`${BOM}${bloques.join('\r\n\r\n')}\r\n`, 'utf8');
}

/** CU-36 A4 · Genera el resumen comercial con los filtros activos y audita la exportación (RNF-06). */
export class ExportarMetricas {
  constructor(
    private readonly tablero: VerMetricasComerciales,
    private readonly uow: UnidadDeTrabajoMetricas,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  async ejecutar(p: {
    filtro: FiltroMetricas;
    formato: FormatoMetricas;
    actorId: string;
  }): Promise<{ archivo: Buffer; nombre: string; contentType: string }> {
    const d = await this.tablero.ejecutar(p.filtro);
    const emitido = this.reloj();
    const hojas = hojasMetricas(d, await this.filtrosLegibles(p.filtro), emitido);
    const archivo = p.formato === 'xlsx' ? await xlsx(hojas, emitido) : csv(hojas);
    await this.uow.auditarExportacion({
      actorId: p.actorId,
      formato: p.formato,
      filtros: {
        desde: p.filtro.desde,
        hasta: p.filtro.hasta,
        editorial: p.filtro.editorial ?? null,
        producto_id: p.filtro.productoId ?? null,
        gestion: p.filtro.gestion ?? null,
        estado_suscripcion: p.filtro.estadoSuscripcion ?? null,
        umbral_stock: p.filtro.umbralStock,
      },
    });
    return {
      archivo,
      nombre: nombreArchivoMetricas(p.filtro.desde, p.filtro.hasta, p.formato),
      contentType: p.formato === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv; charset=utf-8',
    };
  }

  private async filtrosLegibles(f: FiltroMetricas): Promise<{ campo: string; valor: string }[]> {
    const nombres = await this.uow.lectura((repo) => repo.nombres(f)).catch(() => ({ editorial: null, producto: null }));
    const r: { campo: string; valor: string }[] = [];
    if (f.editorial?.tipo === 'propia') r.push({ campo: 'Editorial', valor: 'Marca propia de Acalud' });
    if (f.editorial?.tipo === 'aliadas') r.push({ campo: 'Editorial', valor: 'Editoriales aliadas' });
    if (f.editorial?.tipo === 'una') r.push({ campo: 'Editorial', valor: nombres.editorial ?? f.editorial.id });
    if (f.productoId !== undefined) r.push({ campo: 'Juego', valor: nombres.producto ?? f.productoId });
    if (f.gestion !== undefined) r.push({ campo: 'Tipo de gestión', valor: f.gestion === 'estatal' ? 'Estatal' : 'Privada' });
    if (f.estadoSuscripcion !== undefined) r.push({ campo: 'Estado de suscripción', valor: ESTADO_SUSCRIPCION[f.estadoSuscripcion] ?? f.estadoSuscripcion });
    r.push({ campo: 'Umbral de stock crítico', valor: String(f.umbralStock) });
    return r;
  }
}
