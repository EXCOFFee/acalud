'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alerta,
  Boton,
  Campo,
  EstadoCarga,
  EstadoError,
  Insignia,
  Paginacion,
  Selector,
  Tabla,
  type ColumnaTabla,
} from '@/components/ui';
import { precioARS, SiteNav } from '@/components/site-nav';
import { api, ApiError, type CotizacionAdminFila, type EstadoCotizacion, type PaginaCotizacionesAdmin } from '@/lib/api';
import { CICLOS, ESTADOS, fechaCalendario, fechaHora } from '@/lib/cotizaciones';
import { EditorPresupuesto } from './editor-presupuesto';

const TAMANIO_PAGINA = 20;
const VOLVER = '/admin/cotizaciones';
const FILTRO_VACIO = { estado: '', institucion: '', desde: '', hasta: '' };
type Filtro = typeof FILTRO_VACIO;

/** Filtros y página viven en la URL: se pueden compartir, recargar y volver con "Atrás". */
function aUrl(f: Filtro, pagina: number, id: string | null): string {
  const qs = new URLSearchParams();
  if (id) qs.set('id', id);
  else {
    for (const [k, v] of Object.entries(f)) if (v) qs.set(k, v);
    if (pagina > 1) qs.set('pagina', String(pagina));
  }
  const cola = qs.toString();
  return cola ? `${VOLVER}?${cola}` : VOLVER;
}

/** CU-33 (v2) · Cotizaciones y Presupuestos B2B — bandeja (pasos 1–4). */
export default function AdminCotizacionesPage() {
  const router = useRouter();
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);
  const [filtro, setFiltro] = useState(FILTRO_VACIO);
  const [aplicado, setAplicado] = useState(FILTRO_VACIO);
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState<PaginaCotizacionesAdmin | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [abierta, setAbierta] = useState<string | null>(null);

  const cargar = useCallback((): void => {
    setEstado('cargando');
    api
      .listarCotizacionesAdmin({
        estado: (aplicado.estado || undefined) as EstadoCotizacion | undefined,
        institucion: aplicado.institucion.trim() || undefined,
        desde: aplicado.desde || undefined,
        hasta: aplicado.hasta || undefined,
        pagina,
        tamanio: TAMANIO_PAGINA,
      })
      .then((r) => {
        setResultado(r);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace(`/login?volver=${VOLVER}`);
        else setEstado('error');
      });
  }, [aplicado, pagina, router]);

  useEffect(() => {
    // Enlace directo desde la notificación "Nueva solicitud de cotización" (?id=…).
    const qs = new URLSearchParams(window.location.search);
    const id = qs.get('id');
    if (id) setAbierta(id);
    const desdeUrl = {
      estado: qs.get('estado') ?? '',
      institucion: qs.get('institucion') ?? '',
      desde: qs.get('desde') ?? '',
      hasta: qs.get('hasta') ?? '',
    };
    setFiltro(desdeUrl);
    setAplicado(desdeUrl);
    setPagina(Math.max(1, Number(qs.get('pagina')) || 1));
    api
      .me()
      .then((p) => setEsAdmin(p.es_admin))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace(`/login?volver=${VOLVER}`); // A1
        else setEsAdmin(false);
      });
  }, [router]);

  useEffect(() => {
    if (esAdmin && abierta === null) cargar();
  }, [esAdmin, abierta, cargar]);

  useEffect(() => {
    if (esAdmin) window.history.replaceState(null, '', aUrl(aplicado, pagina, abierta));
  }, [esAdmin, aplicado, pagina, abierta]);

  function abrir(id: string | null): void {
    setAbierta(id);
    window.scrollTo({ top: 0 });
  }

  const accion = (c: CotizacionAdminFila): string =>
    c.estado === 'requested' ? 'Cotizar y Emitir Presupuesto' : c.estado === 'sent' ? 'Ver o ajustar' : 'Ver';

  const columnas: ColumnaTabla<CotizacionAdminFila>[] = [
    { clave: 'numero', encabezado: 'N.º', alinear: 'derecha', render: (c) => `#${c.numero}` },
    { clave: 'institucion', encabezado: 'Institución', ajustar: true, render: (c) => c.institucion },
    { clave: 'fecha', encabezado: 'Solicitada', ajustar: true, render: (c) => fechaHora(c.solicitada_en) },
    { clave: 'estado', encabezado: 'Estado', render: (c) => <Insignia variante={ESTADOS[c.estado].variante}>{ESTADOS[c.estado].etiqueta}</Insignia> },
    { clave: 'ciclo', encabezado: 'Ciclo', render: (c) => CICLOS[c.ciclo] },
    { clave: 'juegos', encabezado: 'Juegos', alinear: 'derecha', render: (c) => c.juegos },
    { clave: 'precio', encabezado: 'Importe', alinear: 'derecha', render: (c) => (c.precio === null ? '—' : precioARS(c.precio)) },
    { clave: 'vigencia', encabezado: 'Vigente hasta', render: (c) => (c.valida_hasta ? fechaCalendario(c.valida_hasta) : '—') },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (c) => (
        <Boton variante={c.estado === 'requested' ? 'primario' : 'fantasma'} aria-label={`${accion(c)} #${c.numero}`} onClick={() => abrir(c.id)}>
          {accion(c)}
        </Boton>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Backoffice · Ludoteca B2B</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Cotizaciones y Presupuestos B2B</h1>

        {esAdmin === null ? <EstadoCarga>Verificando permisos…</EstadoCarga> : null}
        {esAdmin === false ? <Alerta tipo="aviso">No tenés permisos de administrador para acceder a esta sección.</Alerta> : null}

        {esAdmin && abierta !== null ? (
          <EditorPresupuesto key={abierta} cotizacionId={abierta} onVolver={() => abrir(null)} onAbrir={(id) => abrir(id)} />
        ) : null}

        {esAdmin && abierta === null ? (
          <>
            <search>
              <form
                aria-label="Filtrar cotizaciones"
                onSubmit={(e) => {
                  e.preventDefault();
                  setPagina(1);
                  setAplicado({ ...filtro });
                }}
                style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'flex-end' }}
              >
                <div style={{ flex: '1 1 14rem' }}>
                  <Campo id="f_institucion" name="institucion" etiqueta="Institución" type="search" autoComplete="off" value={filtro.institucion} onChange={(e) => setFiltro((f) => ({ ...f, institucion: e.target.value }))} />
                </div>
                <div style={{ flex: '0 1 11rem' }}>
                  <Selector id="f_estado" name="estado" etiqueta="Estado" value={filtro.estado} onChange={(e) => setFiltro((f) => ({ ...f, estado: e.target.value }))}>
                    <option value="">Todos</option>
                    {(Object.keys(ESTADOS) as EstadoCotizacion[]).map((e) => (
                      <option key={e} value={e}>
                        {ESTADOS[e].etiqueta}
                      </option>
                    ))}
                  </Selector>
                </div>
                <div style={{ flex: '0 1 10rem' }}>
                  <Campo id="f_desde" name="desde" etiqueta="Desde" type="date" value={filtro.desde} max={filtro.hasta || undefined} onChange={(e) => setFiltro((f) => ({ ...f, desde: e.target.value }))} />
                </div>
                <div style={{ flex: '0 1 10rem' }}>
                  <Campo id="f_hasta" name="hasta" etiqueta="Hasta" type="date" value={filtro.hasta} min={filtro.desde || undefined} onChange={(e) => setFiltro((f) => ({ ...f, hasta: e.target.value }))} />
                </div>
                <div style={{ marginBottom: '1rem' }}>
                  <Boton variante="fantasma" type="submit">
                    Aplicar
                  </Boton>
                </div>
              </form>
            </search>

            {estado === 'cargando' ? <EstadoCarga>Cargando cotizaciones…</EstadoCarga> : null}
            {estado === 'error' ? <EstadoError titulo="No pudimos cargar las cotizaciones" /> : null}
            {estado === 'ok' && resultado ? (
              resultado.datos.length === 0 ? (
                <Alerta tipo="aviso">No hay cotizaciones que coincidan con los filtros.</Alerta>
              ) : (
                <>
                  <Tabla titulo="Cotizaciones B2B (las solicitadas primero)" columnas={columnas} filas={resultado.datos} claveFila={(c) => c.id} />
                  <Paginacion pagina={pagina} tamanio={TAMANIO_PAGINA} total={resultado.paginacion.total} onCambiar={setPagina} />
                </>
              )
            ) : null}
          </>
        ) : null}
      </main>
    </>
  );
}
