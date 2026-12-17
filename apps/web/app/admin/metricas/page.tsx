'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, Dato, Dialogo, EstadoCarga, EstadoError, Insignia, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { BarraHorizontal } from '@/components/graficos';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type EditorialAdmin, type EstadoSuscripcion, type FiltroMetricas, type ProductoAdminResumen, type TableroMetricas } from '@/lib/api';
import { fechaCalendario } from '@/lib/cotizaciones';
import { CONDICIONES, ESTADOS_SUSCRIPCION, MARGEN_ESTIMADO, NO_DISPONIBLE, num, pct, pesos, RANGO_INVALIDO, rangoAtajo, UBICACIONES } from './etiquetas';

type Editorial = TableroMetricas['editoriales'][number];
type Producto = TableroMetricas['productos'][number];
type AlertaStock = TableroMetricas['alertas_stock']['datos'][number];
type AlertaCartera = TableroMetricas['cartera']['alertas'][number];

interface Form {
  desde: string;
  hasta: string;
  editorial: string;
  producto_id: string;
  gestion: string;
  estado_suscripcion: string;
  umbral: string;
}
const INICIAL: Form = { ...rangoAtajo('30'), editorial: '', producto_id: '', gestion: '', estado_suscripcion: '', umbral: '5' };

const aFiltro = (f: Form): FiltroMetricas => ({
  desde: f.desde,
  hasta: f.hasta,
  editorial: f.editorial || undefined,
  producto_id: f.producto_id || undefined,
  gestion: (f.gestion || undefined) as FiltroMetricas['gestion'],
  estado_suscripcion: (f.estado_suscripcion || undefined) as EstadoSuscripcion | undefined,
  umbral: Number(f.umbral),
});

/** Lista de barras de una sola serie (dataviz: un tono, el título nombra la serie, valores en texto). */
function Barras({ titulo, filas, sufijo }: { titulo: string; filas: { etiqueta: string; valor: number; texto?: string }[]; sufijo: string }) {
  const maximo = Math.max(1, ...filas.map((f) => f.valor));
  return (
    <figure className="tarjeta grafico">
      <figcaption className="grafico__titulo">{titulo}</figcaption>
      {filas.length === 0 ? (
        <p className="campo__ayuda" style={{ margin: 0 }}>
          Sin datos para los filtros aplicados.
        </p>
      ) : (
        <ul style={{ padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
          {filas.map((f) => (
            <BarraHorizontal key={f.etiqueta} etiqueta={f.etiqueta} valor={f.valor} maximo={maximo} sufijo={sufijo} texto={f.texto} />
          ))}
        </ul>
      )}
    </figure>
  );
}

/** CU-36 (v2) · Métricas Comerciales Internas (Backoffice, Módulo C). Solo lectura. */
export default function AdminMetricasPage() {
  const router = useRouter();
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);
  const [editoriales, setEditoriales] = useState<EditorialAdmin[]>([]);
  const [productos, setProductos] = useState<ProductoAdminResumen[]>([]);
  const [form, setForm] = useState<Form>(INICIAL);
  const [aplicado, setAplicado] = useState<Form>(INICIAL);
  const [errRango, setErrRango] = useState<string | null>(null);
  const [datos, setDatos] = useState<TableroMetricas | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [exportando, setExportando] = useState(false);
  const [formato, setFormato] = useState<'xlsx' | 'csv'>('xlsx');
  const [generando, setGenerando] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login?volver=/admin/metricas'); // A6 → CU-02
        return true;
      }
      return false;
    },
    [router],
  );

  useEffect(() => {
    api
      .me()
      .then((p) => setEsAdmin(p.es_admin))
      .catch((err: unknown) => {
        if (!alExpirar(err)) setEsAdmin(false);
      });
  }, [alExpirar]);

  useEffect(() => {
    if (esAdmin) api.listarEditorialesAdmin().then((r) => setEditoriales(r.editoriales)).catch(() => setEditoriales([]));
  }, [esAdmin]);

  // Selector de juego: se acota a la editorial elegida (hasta 100 juegos).
  useEffect(() => {
    if (!esAdmin) return;
    const editorialId = form.editorial && form.editorial !== 'propia' && form.editorial !== 'aliadas' ? form.editorial : undefined;
    api
      .listarProductosAdmin({ editorial_id: editorialId, tamanio: 100 })
      .then((r) => setProductos(r.datos))
      .catch(() => setProductos([]));
  }, [esAdmin, form.editorial]);

  const cargar = useCallback((): void => {
    setEstado('cargando');
    api
      .verMetricasAdmin(aFiltro(aplicado))
      .then((d) => {
        setDatos(d);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (alExpirar(err)) return;
        if (err instanceof ApiError && err.status === 422) setErrRango(err.problema.detail ?? RANGO_INVALIDO);
        setEstado('error');
      });
  }, [aplicado, alExpirar]);

  useEffect(() => {
    if (esAdmin) cargar();
  }, [esAdmin, cargar]);

  /** Paso 6 / A5: valida el rango antes de consultar. */
  function aplicar(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    if (form.desde && form.hasta && form.desde > form.hasta) {
      setErrRango(RANGO_INVALIDO);
      document.getElementById('met_desde')?.focus();
      return;
    }
    setErrRango(null);
    setAviso(null);
    setAplicado({ ...form });
  }

  function atajo(a: '30' | '90' | 'anio'): void {
    const f = { ...form, ...rangoAtajo(a) };
    setForm(f);
    setErrRango(null);
    setAplicado(f);
  }

  async function exportar(): Promise<void> {
    if (generando) return;
    setGenerando(true);
    try {
      await api.exportarMetricasAdmin(aFiltro(aplicado), formato);
      setExportando(false);
      setAviso({ tipo: 'ok', texto: `Resumen comercial descargado en formato ${formato === 'xlsx' ? 'Excel' : 'CSV'}.` });
    } catch (err) {
      if (alExpirar(err)) return;
      setExportando(false);
      setAviso({ tipo: 'error', texto: err instanceof ApiError && err.problema.detail ? err.problema.detail : NO_DISPONIBLE });
    } finally {
      setGenerando(false);
    }
  }

  const k = datos?.kpis;
  const porProducto = Boolean(aplicado.editorial || aplicado.producto_id);

  const colEditoriales: ColumnaTabla<Editorial>[] = [
    {
      clave: 'nombre',
      encabezado: 'Editorial', ajustar: true,
      render: (e) => (
        <>
          {e.nombre} {e.propia ? <Insignia variante="marca">Marca propia</Insignia> : null}
          {e.con_estimados ? (
            <span className="campo__ayuda" style={{ display: 'block' }}>
              Incluye juegos con margen estimado
            </span>
          ) : null}
          {e.con_sin_dato ? (
            <span className="campo__ayuda" style={{ display: 'block' }}>
              Hay juegos sin costo ni margen referencial
            </span>
          ) : null}
        </>
      ),
    },
    { clave: 'unidades', encabezado: 'Unidades', alinear: 'derecha', render: (e) => num(e.unidades) },
    { clave: 'ventas', encabezado: 'Ventas', alinear: 'derecha', render: (e) => pesos(e.ventas) },
    { clave: 'margen', encabezado: 'Margen', alinear: 'derecha', render: (e) => pesos(e.margen) },
    { clave: 'margen_pct', encabezado: 'Margen real', alinear: 'derecha', render: (e) => pct(e.margen_pct) },
    { clave: 'ref', encabezado: 'Margen referencial', alinear: 'derecha', render: (e) => pct(e.margen_referencial_pct) },
    { clave: 'desvio', encabezado: 'Desvío', alinear: 'derecha', render: (e) => (e.desvio_pp === null ? 'N/D' : `${e.desvio_pp > 0 ? '+' : ''}${e.desvio_pp.toLocaleString('es-AR')} p.p.`) },
  ];

  const colProductos: ColumnaTabla<Producto>[] = [
    {
      clave: 'titulo',
      encabezado: 'Juego', ajustar: true,
      render: (p) => (
        <>
          {p.titulo}
          <span className="campo__ayuda" style={{ display: 'block' }}>
            {p.editorial ?? 'Sin editorial'}
          </span>
        </>
      ),
    },
    { clave: 'unidades', encabezado: 'Unidades', alinear: 'derecha', render: (p) => num(p.unidades) },
    { clave: 'ventas', encabezado: 'Ventas', alinear: 'derecha', render: (p) => pesos(p.ventas) },
    { clave: 'descuento', encabezado: 'Desc. por volumen', alinear: 'derecha', render: (p) => (p.descuento_volumen > 0 ? pesos(p.descuento_volumen) : '—') },
    { clave: 'margen', encabezado: 'Margen', alinear: 'derecha', render: (p) => pesos(p.margen) },
    { clave: 'margen_pct', encabezado: 'Margen %', alinear: 'derecha', render: (p) => pct(p.margen_pct) },
    {
      clave: 'origen',
      encabezado: 'Costo',
      render: (p) =>
        p.origen_costo === 'real' ? (
          'Lotes recibidos'
        ) : p.origen_costo === 'estimado' ? (
          <span className="semaforo semaforo--ambar">{MARGEN_ESTIMADO}</span>
        ) : (
          <span className="semaforo semaforo--gris">Sin costo ni margen referencial</span>
        ),
    },
  ];

  const colStock: ColumnaTabla<AlertaStock>[] = [
    {
      clave: 'titulo',
      encabezado: 'Juego', ajustar: true,
      render: (a) => (
        <>
          {a.titulo}
          <span className="campo__ayuda" style={{ display: 'block' }}>
            {[a.sku, a.editorial ?? 'Sin editorial'].filter(Boolean).join(' · ')}
          </span>
        </>
      ),
    },
    { clave: 'stock', encabezado: 'Stock', alinear: 'derecha', render: (a) => (a.stock <= 0 ? <Insignia variante="off">Sin stock</Insignia> : <span className="semaforo semaforo--ambar">{num(a.stock)} u.</span>) },
    { clave: 'costo', encabezado: 'Último costo', alinear: 'derecha', render: (a) => pesos(a.ultimo_costo) },
    { clave: 'vendidas', encabezado: 'Vendidas', alinear: 'derecha', render: (a) => num(a.vendidas_periodo) },
    { clave: 'cobertura', encabezado: 'Cobertura', alinear: 'derecha', render: (a) => (a.cobertura_dias === null ? 'Sin ventas en el período' : `${a.cobertura_dias.toLocaleString('es-AR')} días`) },
  ];

  const colCartera: ColumnaTabla<AlertaCartera>[] = [
    { clave: 'institucion', encabezado: 'Institución', ajustar: true, render: (a) => (a.numero_presupuesto === null ? a.institucion : `${a.institucion} · Presupuesto #${a.numero_presupuesto}`) },
    { clave: 'estado', encabezado: 'Estado', render: (a) => (a.estado === 'past_due' ? <Insignia variante="off">En mora</Insignia> : <span className="semaforo semaforo--ambar">Vence pronto</span>) },
    { clave: 'vencimiento', encabezado: 'Próximo vencimiento', render: (a) => (a.proximo_vencimiento ? fechaCalendario(a.proximo_vencimiento) : '—') },
    { clave: 'precio', encabezado: 'Precio acordado', alinear: 'derecha', render: (a) => `${pesos(a.precio)} ${a.ciclo === 'annual' ? 'anual' : 'mensual'}` },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Backoffice · Uso interno</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Métricas Comerciales Internas</h1>
        {esAdmin === null ? <EstadoCarga>Verificando permisos…</EstadoCarga> : null}
        {esAdmin === false ? <Alerta tipo="aviso">No tenés permisos de administrador para acceder a esta sección.</Alerta> : null}

        {esAdmin ? (
          <>
            {/* Sección 1 — Barra de filtros. */}
            <search>
              <form className="tarjeta filtros-dashboard" aria-label="Filtrar las métricas" noValidate onSubmit={aplicar}>
                <div className="filtros-dashboard__atajos" role="group" aria-label="Atajos de período">
                  <Boton variante="fantasma" type="button" onClick={() => atajo('30')}>
                    Últimos 30 días
                  </Boton>
                  <Boton variante="fantasma" type="button" onClick={() => atajo('90')}>
                    Últimos 90 días
                  </Boton>
                  <Boton variante="fantasma" type="button" onClick={() => atajo('anio')}>
                    Año en curso
                  </Boton>
                </div>
                <Campo id="met_desde" name="desde" etiqueta="Desde" type="date" value={form.desde} onChange={(e) => setForm((f) => ({ ...f, desde: e.target.value }))} error={errRango ?? undefined} />
                <Campo id="met_hasta" name="hasta" etiqueta="Hasta" type="date" value={form.hasta} onChange={(e) => setForm((f) => ({ ...f, hasta: e.target.value }))} />
                <Selector id="met_editorial" name="editorial" etiqueta="Editorial" value={form.editorial} onChange={(e) => setForm((f) => ({ ...f, editorial: e.target.value, producto_id: '' }))}>
                  <option value="">Todas</option>
                  <option value="propia">Marca propia de Acalud</option>
                  <option value="aliadas">Editoriales aliadas</option>
                  {editoriales.map((ed) => (
                    <option key={ed.id} value={ed.id}>
                      {ed.nombre}
                    </option>
                  ))}
                </Selector>
                <Selector id="met_producto" name="producto_id" etiqueta="Juego" value={form.producto_id} onChange={(e) => setForm((f) => ({ ...f, producto_id: e.target.value }))}>
                  <option value="">Todos</option>
                  {productos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.titulo}
                    </option>
                  ))}
                </Selector>
                <Selector id="met_gestion" name="gestion" etiqueta="Tipo de gestión (B2B)" value={form.gestion} onChange={(e) => setForm((f) => ({ ...f, gestion: e.target.value }))}>
                  <option value="">Todas</option>
                  <option value="estatal">Estatal</option>
                  <option value="privada">Privada</option>
                </Selector>
                <Selector id="met_estado" name="estado_suscripcion" etiqueta="Estado de suscripción (B2B)" value={form.estado_suscripcion} onChange={(e) => setForm((f) => ({ ...f, estado_suscripcion: e.target.value }))}>
                  <option value="">Todos</option>
                  {Object.entries(ESTADOS_SUSCRIPCION).map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </Selector>
                <Campo id="met_umbral" name="umbral" etiqueta="Umbral de stock crítico" type="number" inputMode="numeric" min={0} max={10000} value={form.umbral} onChange={(e) => setForm((f) => ({ ...f, umbral: e.target.value }))} />
                <div className="filtros-dashboard__acciones">
                  <Boton variante="primario" type="submit">
                    Aplicar Filtros
                  </Boton>
                  <Boton
                    variante="fantasma"
                    type="button"
                    disabled={estado !== 'ok'}
                    onClick={() => {
                      setAviso(null);
                      setExportando(true);
                    }}
                  >
                    Exportar Resumen (.xlsx / .csv)
                  </Boton>
                </div>
              </form>
            </search>

            {aviso ? <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta> : null}
            {estado === 'cargando' ? <EstadoCarga>Consolidando métricas…</EstadoCarga> : null}
            {estado === 'error' && !errRango ? (
              // A6
              <EstadoError
                titulo={NO_DISPONIBLE}
                accion={
                  <Boton variante="primario" onClick={cargar}>
                    Reintentar
                  </Boton>
                }
              />
            ) : null}

            {estado === 'ok' && datos && k ? (
              <>
                <p className="campo__ayuda" aria-live="polite">
                  Período: {fechaCalendario(datos.periodo.desde)} al {fechaCalendario(datos.periodo.hasta)} ({num(datos.periodo.dias)} días).
                </p>

                {/* Sección 2 — KPIs financieros y comerciales. */}
                <section aria-labelledby="t-kpis" className="seccion-dashboard">
                  <h2 id="t-kpis">Indicadores financieros y comerciales</h2>
                  <div className="kpis-dashboard">
                    {porProducto ? (
                      <Dato etiqueta="Ventas B2C de los juegos filtrados">{pesos(k.ingresos_b2c.neto_productos)}</Dato>
                    ) : (
                      <Dato etiqueta="Ingresos B2C confirmados">{pesos(k.ingresos_b2c.total_con_envio)}</Dato>
                    )}
                    {porProducto ? null : <Dato etiqueta="Neto sin envío">{pesos(k.ingresos_b2c.neto_productos)}</Dato>}
                    <Dato etiqueta="Unidades vendidas">{num(k.unidades)}</Dato>
                    <Dato etiqueta="Descuentos por volumen">{pesos(k.descuentos_volumen)}</Dato>
                    <Dato etiqueta="Margen bruto real B2C">
                      {pesos(k.margen.monto)} · {pct(k.margen.pct)}
                    </Dato>
                    <Dato etiqueta="Ingresos B2B cobrados">{pesos(k.ingresos_b2b.cobrado)}</Dato>
                    <Dato etiqueta="Recurrente activo (por mes)">{pesos(k.ingresos_b2b.recurrente_mensual)}</Dato>
                    <Dato etiqueta="Conversión de cotizaciones">
                      {pct(k.conversion_b2b.pct)} · {num(k.conversion_b2b.aprobadas)} de {num(k.conversion_b2b.emitidas)}
                    </Dato>
                  </div>
                  <p className="campo__ayuda">
                    Solo cuentan las órdenes pagadas, en preparación, despachadas o entregadas. Fuera del ingreso: {num(k.ordenes_no_confirmadas.pendientes)} pendientes de pago y{' '}
                    {num(k.ordenes_no_confirmadas.canceladas)} canceladas.
                    {k.margen.productos_estimados > 0 ? ` ${num(k.margen.productos_estimados)} juego(s) con margen estimado (sin lote de compra registrado).` : ''}
                    {k.margen.productos_sin_dato > 0 ? ` ${num(k.margen.productos_sin_dato)} juego(s) sin costo ni margen referencial quedan fuera del margen.` : ''}
                  </p>
                </section>

                {/* Sección 3 — Desempeño por editorial y reposición. */}
                <section aria-labelledby="t-editoriales" className="seccion-dashboard">
                  <h2 id="t-editoriales">Desempeño por editorial y reposición</h2>
                  <div className="grilla-dashboard">
                    <Barras titulo="Ventas B2C por editorial" filas={datos.editoriales.map((e) => ({ etiqueta: e.nombre, valor: e.ventas, texto: pesos(e.ventas) }))} sufijo="" />
                    <Barras titulo="Unidades vendidas por editorial" filas={datos.editoriales.map((e) => ({ etiqueta: e.nombre, valor: e.unidades }))} sufijo=" u." />
                  </div>
                  {datos.editoriales.length > 0 ? (
                    <>
                      <Tabla titulo="Ventas y margen real por editorial" columnas={colEditoriales} filas={datos.editoriales} claveFila={(e) => e.id ?? 'sin-editorial'} />
                      <Tabla titulo="Ventas y margen por juego" columnas={colProductos} filas={datos.productos} claveFila={(p) => p.id} />
                    </>
                  ) : null}

                  <h3 style={{ fontSize: '1.05rem', marginTop: '1.2rem' }}>Alertas de stock bajo</h3>
                  {datos.alertas_stock.datos.length === 0 ? (
                    <p className="campo__ayuda">Ningún juego activo está en cero ni por debajo de {num(datos.alertas_stock.umbral)} unidades.</p>
                  ) : (
                    <Tabla titulo={`Juegos en cero o con menos de ${num(datos.alertas_stock.umbral)} unidades`} columnas={colStock} filas={datos.alertas_stock.datos} claveFila={(a) => a.id} />
                  )}
                  <p>
                    <Link href="/admin/inventario">Cargar reposición mayorista (Inventario y Compras)</Link>
                  </p>
                </section>

                {/* Sección 4 — Salud de la cartera B2B. */}
                <section aria-labelledby="t-cartera" className="seccion-dashboard">
                  <h2 id="t-cartera">Salud de la cartera B2B</h2>
                  <div className="grilla-dashboard">
                    <Barras
                      titulo="Suscripciones por estado"
                      filas={(Object.keys(ESTADOS_SUSCRIPCION) as EstadoSuscripcion[]).map((s) => ({ etiqueta: ESTADOS_SUSCRIPCION[s], valor: datos.cartera.por_estado[s] ?? 0 }))}
                      sufijo=""
                    />
                  </div>
                  <h3 style={{ fontSize: '1.05rem', marginTop: '1.2rem' }}>Vencimientos y cobranza</h3>
                  {datos.cartera.alertas.length === 0 ? (
                    <p className="campo__ayuda">No hay suscripciones en mora ni que venzan en los próximos 15 días.</p>
                  ) : (
                    <Tabla titulo="Cuentas en mora y vencimientos de los próximos 15 días" columnas={colCartera} filas={datos.cartera.alertas} claveFila={(a) => a.id} />
                  )}
                  <p>
                    <Link href="/admin/suscripciones">Gestionar suscripciones y cobros</Link>
                  </p>
                </section>

                {/* Sección 5 — Flota en comodato. */}
                <section aria-labelledby="t-flota" className="seccion-dashboard">
                  <h2 id="t-flota">Flota en comodato</h2>
                  <div className="kpis-dashboard">
                    <Dato etiqueta="Ejemplares activos">{num(datos.flota.copias_activas)}</Dato>
                    <Dato etiqueta="Inversión en flota activa">{pesos(datos.flota.inversion)}</Dato>
                    <Dato etiqueta="Ingresos B2B acumulados">{pesos(datos.flota.ingresos_b2b_acumulados)}</Dato>
                    <Dato etiqueta="Tickets abiertos">
                      {num(datos.flota.tickets_abiertos)} · {pct(datos.flota.tasa_tickets_pct)}
                    </Dato>
                    <Dato etiqueta="Cargos de recupero">{pesos(datos.flota.cargos_recupero)}</Dato>
                  </div>
                  <div className="grilla-dashboard">
                    <Barras titulo="Ejemplares por ubicación" filas={UBICACIONES.map((u) => ({ etiqueta: u.etiqueta, valor: datos.flota.por_ubicacion[u.clave] ?? 0 }))} sufijo=" ejemplares" />
                    <Barras titulo="Ejemplares por condición" filas={CONDICIONES.map((c) => ({ etiqueta: c.etiqueta, valor: datos.flota.por_condicion[c.clave] ?? 0 }))} sufijo=" ejemplares" />
                  </div>
                  <p className="campo__ayuda">Tickets abiertos: mantenimiento y reposición sin resolver, sobre los ejemplares activos.</p>
                </section>
              </>
            ) : null}

            {/* A4: exportación del resumen comercial. */}
            <Dialogo
              abierto={exportando}
              onCerrar={() => setExportando(false)}
              titulo="Exportar el resumen comercial"
              acciones={
                <>
                  <Boton variante="fantasma" autoFocus onClick={() => setExportando(false)}>
                    Volver
                  </Boton>
                  <Boton variante="primario" cargando={generando} onClick={() => void exportar()}>
                    Descargar
                  </Boton>
                </>
              }
            >
              <p>Incluye ventas por editorial y por juego, margen real, alertas de reposición, cartera de suscripciones y flota, con los filtros aplicados. La descarga queda registrada en auditoría.</p>
              <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="campo__label">Formato</legend>
                <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', minHeight: '2.75rem' }}>
                  <input type="radio" name="met_formato" value="xlsx" checked={formato === 'xlsx'} onChange={() => setFormato('xlsx')} /> Excel (.xlsx)
                </label>
                <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', minHeight: '2.75rem' }}>
                  <input type="radio" name="met_formato" value="csv" checked={formato === 'csv'} onChange={() => setFormato('csv')} /> CSV (.csv)
                </label>
              </fieldset>
            </Dialogo>
          </>
        ) : null}
      </main>
    </>
  );
}
