'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, EstadoCarga, EstadoError, Insignia, Paginacion, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { precioARS, SiteNav } from '@/components/site-nav';
import { api, ApiError, type ContadoresOrdenes, type EstadoOrden, type MedioPagoOrden, type OrdenAdminFila } from '@/lib/api';
import { fechaHora } from '@/lib/cotizaciones';
import { ESTADOS_ORDEN, MEDIOS } from './estados';
import { FichaOrden } from './ficha';

const TAMANIO = 20;
const VACIO = { q: '', estado: '', medio: '', desde: '', hasta: '' };
type Filtro = typeof VACIO;

/** Paso 3 / RNF-01: contadores rápidos; cada uno aplica su filtro. */
const ATAJOS: { clave: keyof ContadoresOrdenes; etiqueta: string; filtro: Partial<Filtro> }[] = [
  { clave: 'transferencias_por_revisar', etiqueta: 'Transferencias por revisar', filtro: { estado: 'pending', medio: 'bank_transfer' } },
  { clave: 'pendientes', etiqueta: 'Pendientes de pago', filtro: { estado: 'pending' } },
  { clave: 'pagadas', etiqueta: 'Pagadas sin preparar', filtro: { estado: 'paid' } },
  { clave: 'en_preparacion', etiqueta: 'En preparación', filtro: { estado: 'preparing' } },
  { clave: 'despachadas', etiqueta: 'Despachadas', filtro: { estado: 'shipped' } },
  { clave: 'en_revision', etiqueta: 'En revisión', filtro: { estado: 'under_review' } },
];

/** CU-32 (v2) · Órdenes B2C y Despachos (Backoffice, Módulo C). */
export default function AdminOrdenesPage() {
  const router = useRouter();
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);
  const [filtro, setFiltro] = useState<Filtro>(VACIO);
  const [aplicado, setAplicado] = useState<Filtro>(VACIO);
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ contadores: ContadoresOrdenes; datos: OrdenAdminFila[]; total: number } | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [abierta, setAbierta] = useState<string | null>(null);

  useEffect(() => {
    api
      .me()
      .then((p) => setEsAdmin(p.es_admin))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/ordenes'); // A8 → CU-02
        else setEsAdmin(false);
      });
  }, [router]);

  const cargar = useCallback((): void => {
    setEstado('cargando');
    api
      .listarOrdenesAdmin({
        q: aplicado.q.trim() || undefined,
        estado: (aplicado.estado || undefined) as EstadoOrden | undefined,
        medio: (aplicado.medio || undefined) as MedioPagoOrden | undefined,
        desde: aplicado.desde || undefined,
        hasta: aplicado.hasta || undefined,
        pagina,
        tamanio: TAMANIO,
      })
      .then((r) => {
        setRes({ contadores: r.contadores, datos: r.datos, total: r.paginacion.total });
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/ordenes');
        else setEstado('error');
      });
  }, [aplicado, pagina, router]);

  useEffect(() => {
    if (esAdmin) cargar();
  }, [esAdmin, cargar]);

  const aplicar = (f: Filtro): void => {
    setFiltro(f);
    setPagina(1);
    setAplicado(f);
  };
  const hayFiltros = Object.values(aplicado).some((v) => v !== '');

  const columnas: ColumnaTabla<OrdenAdminFila>[] = [
    { clave: 'numero', encabezado: 'Orden', render: (o) => <span translate="no">{o.numero}</span> },
    { clave: 'fecha', encabezado: 'Fecha', ajustar: true, render: (o) => fechaHora(o.fecha) },
    {
      clave: 'comprador',
      encabezado: 'Comprador', ajustar: true,
      render: (o) => (
        <>
          {o.comprador}
          <span className="campo__ayuda" style={{ display: 'block' }}>
            {o.email}
          </span>
        </>
      ),
    },
    { clave: 'medio', encabezado: 'Medio de pago', render: (o) => MEDIOS[o.medio] },
    { clave: 'total', encabezado: 'Total', alinear: 'derecha', render: (o) => precioARS(o.total) },
    { clave: 'estado', encabezado: 'Estado', render: (o) => <Insignia variante={ESTADOS_ORDEN[o.estado].variante}>{ESTADOS_ORDEN[o.estado].etiqueta}</Insignia> },
    { clave: 'comprobante', encabezado: 'Comprobante', render: (o) => (o.tiene_comprobante ? 'Adjunto' : '—') },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (o) => (
        <Boton variante="fantasma" aria-label={`Gestionar la orden ${o.numero}`} onClick={() => setAbierta(o.id)}>
          Gestionar
        </Boton>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Backoffice · E-commerce B2C</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Órdenes B2C y Despachos</h1>
        {esAdmin === null ? <EstadoCarga>Verificando permisos…</EstadoCarga> : null}
        {esAdmin === false ? <Alerta tipo="aviso">No tenés permisos de administrador para acceder a esta sección.</Alerta> : null}

        {esAdmin ? (
          <>
            {res ? (
              <nav aria-label="Atajos por estado" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.2rem' }}>
                {ATAJOS.map((a) => {
                  const f = { ...VACIO, ...a.filtro };
                  const activo = aplicado.estado === f.estado && aplicado.medio === f.medio && !aplicado.q && !aplicado.desde && !aplicado.hasta;
                  return (
                    <Boton key={a.clave} variante={activo ? 'primario' : 'fantasma'} aria-pressed={activo} onClick={() => aplicar(f)}>
                      {a.etiqueta} <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{res.contadores[a.clave]}</span>
                    </Boton>
                  );
                })}
              </nav>
            ) : null}

            <search>
              <form
                aria-label="Filtrar órdenes"
                onSubmit={(e) => {
                  e.preventDefault();
                  aplicar({ ...filtro });
                }}
                style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'flex-end' }}
              >
                <div style={{ flex: '1 1 16rem' }}>
                  <Campo id="ord_q" name="q" etiqueta="Número, nombre o correo" type="search" autoComplete="off" spellCheck={false} value={filtro.q} onChange={(e) => setFiltro((f) => ({ ...f, q: e.target.value }))} />
                </div>
                <div style={{ flex: '0 1 12rem' }}>
                  <Selector id="ord_estado" name="estado" etiqueta="Estado" value={filtro.estado} onChange={(e) => setFiltro((f) => ({ ...f, estado: e.target.value }))}>
                    <option value="">Todos</option>
                    {Object.entries(ESTADOS_ORDEN).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.etiqueta}
                      </option>
                    ))}
                  </Selector>
                </div>
                <div style={{ flex: '0 1 11rem' }}>
                  <Selector id="ord_medio" name="medio" etiqueta="Medio de pago" value={filtro.medio} onChange={(e) => setFiltro((f) => ({ ...f, medio: e.target.value }))}>
                    <option value="">Todos</option>
                    {Object.entries(MEDIOS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </Selector>
                </div>
                <div style={{ flex: '0 1 10rem' }}>
                  <Campo id="ord_desde" name="desde" etiqueta="Desde" type="date" value={filtro.desde} onChange={(e) => setFiltro((f) => ({ ...f, desde: e.target.value }))} />
                </div>
                <div style={{ flex: '0 1 10rem' }}>
                  <Campo id="ord_hasta" name="hasta" etiqueta="Hasta" type="date" min={filtro.desde || undefined} value={filtro.hasta} onChange={(e) => setFiltro((f) => ({ ...f, hasta: e.target.value }))} />
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
                  <Boton variante="primario" type="submit">
                    Aplicar
                  </Boton>
                  {hayFiltros ? (
                    <Boton variante="fantasma" type="button" onClick={() => aplicar(VACIO)}>
                      Limpiar filtros
                    </Boton>
                  ) : null}
                </div>
              </form>
            </search>

            {estado === 'cargando' ? <EstadoCarga>Cargando órdenes…</EstadoCarga> : null}
            {estado === 'error' ? <EstadoError titulo="No pudimos cargar las órdenes" /> : null}
            {estado === 'ok' && res ? (
              res.datos.length === 0 ? (
                // A2: estado vacío con "Limpiar filtros".
                <div className="tarjeta">
                  <p style={{ marginTop: 0 }}>No se encontraron órdenes con los criterios aplicados.</p>
                  {hayFiltros ? (
                    <Boton variante="fantasma" onClick={() => aplicar(VACIO)}>
                      Limpiar filtros
                    </Boton>
                  ) : null}
                </div>
              ) : (
                <>
                  <Tabla titulo="Órdenes, las más recientes primero" columnas={columnas} filas={res.datos} claveFila={(o) => o.id} />
                  <Paginacion pagina={pagina} tamanio={TAMANIO} total={res.total} onCambiar={setPagina} />
                </>
              )
            ) : null}

            {abierta ? <FichaOrden key={abierta} id={abierta} onCerrar={() => setAbierta(null)} onCambio={cargar} /> : null}
          </>
        ) : null}
      </main>
    </>
  );
}
