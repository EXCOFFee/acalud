'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, Dato, EstadoCarga, EstadoError, EstadoVacio, IconoGraficoLinea, Paginacion, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { BarraHorizontal } from '@/components/graficos';
import { api, ApiError, type DashboardPi, type FiltroDashboardPi, PROBLEMA_DASHBOARD_SOLO_ENCARGADO } from '@/lib/api';
import { cicloLectivo, cuatrimestre, ultimosDias } from '@/lib/periodo-escolar';
import { DetalleSesion, fechaDia, Puntaje } from '../../mis-sesiones/detalle';
import { Evolucion } from './evolucion';
import { ExportarReporte } from './exportar';
import { IndicadoresPi } from './indicadores';

const LIMITE = 20;
const ESTADO_SUS: Record<string, string> = {
  active: 'activa',
  past_due: 'en mora',
  cancellation_requested: 'en baja',
  retrieving: 'en retiro',
  closed: 'cerrada',
  cancelled: 'cancelada',
  pending_payment: 'pendiente de pago',
};
const CONDICION = [
  { clave: 'intact', etiqueta: 'Íntegros' },
  { clave: 'incomplete', etiqueta: 'Incompletos' },
  { clave: 'damaged', etiqueta: 'Dañados' },
  { clave: 'retired', etiqueta: 'De baja' },
] as const;
const num = (n: number) => n.toLocaleString('es-AR');

/** CU-28 (v2) · Dashboard y Reportes del PI: panel unificado del Encargado (solo lectura). */
export default function DashboardPiPage() {
  const router = useRouter();
  const [escuela, setEscuela] = useState<string | null>(null);
  const [datos, setDatos] = useState<DashboardPi | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'bloqueado'>('cargando');
  const [aviso, setAviso] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<FiltroDashboardPi>({});
  const [aplicados, setAplicados] = useState<FiltroDashboardPi>({});
  const [tabla, setTabla] = useState<{ orden: NonNullable<FiltroDashboardPi['orden']>; dir: 'asc' | 'desc'; pagina: number }>({ orden: 'fecha', dir: 'desc', pagina: 1 });
  const [errorFiltro, setErrorFiltro] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<string | null>(null);

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login?volver=/institucion/dashboard'); // A6: a CU-02
        return true;
      }
      return false;
    },
    [router],
  );

  const cargar = useCallback(
    async (inst: string, f: FiltroDashboardPi, t: typeof tabla): Promise<void> => {
      setEstado('cargando');
      try {
        const d = await api.dashboardPi(inst, { ...f, ...t, limite: LIMITE });
        setDatos(d);
        // Paso 3: la barra muestra los filtros que el servidor aplicó (suscripción y rango por defecto).
        if (d.filtro) setBorrador((b) => ({ ...b, suscripcion_id: d.filtro!.suscripcion_id, desde: d.filtro!.desde, hasta: d.filtro!.hasta }));
        setEstado('ok');
      } catch (err) {
        if (alExpirar(err)) return;
        if (err instanceof ApiError && (err.problema.type === PROBLEMA_DASHBOARD_SOLO_ENCARGADO || err.status === 403 || err.status === 404)) {
          setAviso(err.problema.detail ?? 'El Dashboard Institucional está reservado al Encargado de Ludoteca / Equipo Directivo.'); // A1
          setEstado('bloqueado');
        } else if (err instanceof ApiError && err.status === 422) {
          setErrorFiltro(err.problema.detail ?? 'Revisá los filtros.');
          setEstado('ok');
          requestAnimationFrame(() => document.getElementById('dash-desde')?.focus()); // 3.3.1: foco en el campo con error
        } else setEstado('error'); // A6
      }
    },
    [alExpirar],
  );

  useEffect(() => {
    const pedida = new URLSearchParams(window.location.search).get('institucion');
    api
      .misMembresias()
      .then((r) => {
        const propia = r.escuelas.find((e) => e.id === pedida && e.rol === 'encargado') ?? r.escuelas.find((e) => e.rol === 'encargado');
        if (!propia) {
          setAviso('El Dashboard Institucional está reservado al Encargado de Ludoteca / Equipo Directivo. Podés consultar tu historial personal en Mis Sesiones.'); // A1
          setEstado('bloqueado');
          return;
        }
        setEscuela(propia.id);
        void cargar(propia.id, {}, { orden: 'fecha', dir: 'desc', pagina: 1 });
      })
      .catch((err: unknown) => {
        if (!alExpirar(err)) setEstado('error');
      });
  }, [cargar, alExpirar]);

  function aplicar(e?: FormEvent<HTMLFormElement>, f: FiltroDashboardPi = borrador): void {
    e?.preventDefault();
    if (!escuela) return;
    // A3: rango inválido, sin consultar.
    if (f.desde && f.hasta && f.desde > f.hasta) {
      setErrorFiltro('La fecha inicial no puede ser posterior a la fecha final');
      requestAnimationFrame(() => document.getElementById('dash-desde')?.focus());
      return;
    }
    setErrorFiltro(null);
    const t = { ...tabla, pagina: 1 };
    setAplicados(f);
    setTabla(t);
    void cargar(escuela, f, t);
  }

  function restablecer(): void {
    const f = { suscripcion_id: aplicados.suscripcion_id };
    setBorrador(f);
    aplicar(undefined, f);
  }

  function atajo(r: { desde: string; hasta: string }): void {
    setBorrador((b) => ({ ...b, ...r }));
  }

  function cambiarTabla(t: Partial<typeof tabla>): void {
    if (!escuela) return;
    const nueva = { ...tabla, ...t };
    setTabla(nueva);
    void cargar(escuela, aplicados, nueva);
  }

  const cargarDetalle = useCallback((id: string) => api.sesionDashboard(escuela ?? '', id), [escuela]);
  const k = datos?.kpis;
  const hayFiltros = Object.entries(aplicados).some(([c, v]) => c !== 'suscripcion_id' && c !== 'desde' && c !== 'hasta' && v);
  const vacio = k !== undefined && k.sesiones === 0 && k.prestamos === 0;

  const columnas: ColumnaTabla<DashboardPi['sesiones'][number]>[] = [
    { clave: 'fecha', encabezado: 'Fecha', render: (s) => fechaDia(s.fecha) },
    { clave: 'docente', encabezado: 'Docente', ajustar: true, render: (s) => s.docente ?? '—' },
    { clave: 'juego', encabezado: 'Juego', ajustar: true, render: (s) => s.titulo },
    { clave: 'curso', encabezado: 'Curso', render: (s) => s.curso },
    { clave: 'alumnos', encabezado: 'Alumnos', render: (s) => s.alumnos, alinear: 'derecha' },
    { clave: 'duracion', encabezado: 'Minutos', render: (s) => s.duracion, alinear: 'derecha' },
    { clave: 'satisfaccion', encabezado: 'Satisfacción', render: (s) => <Puntaje n={s.satisfaccion} /> },
    {
      clave: 'accion',
      encabezado: 'Respuestas',
      render: (s) => (
        <Boton variante="fantasma" onClick={() => setDetalle(s.id)} aria-label={`Ver respuestas de la sesión del ${fechaDia(s.fecha)} de ${s.docente ?? 'docente'}`}>
          Ver
        </Boton>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '1.6rem' }}>
        <p className="eyebrow">Módulo Ludotecas</p>
        <h1 style={{ fontSize: 'clamp(1.6rem, 5vw, 2.3rem)', margin: '0.3rem 0 1rem', textWrap: 'balance' }}>Dashboard y Reportes del PI</h1>

        {estado === 'bloqueado' ? (
          <Alerta tipo="aviso">
            {aviso} <Link href="/mis-sesiones">Ir a Mis Sesiones</Link>
          </Alerta>
        ) : null}
        {estado === 'error' ? (
          <EstadoError
            titulo="No pudimos generar las métricas en este momento. Probá acotando el rango de fechas o reintentá"
            accion={
              <Boton variante="primario" onClick={() => escuela && void cargar(escuela, aplicados, tabla)}>
                Reintentar
              </Boton>
            }
          />
        ) : null}
        {estado === 'cargando' && !datos ? <EstadoCarga>Cargando…</EstadoCarga> : null}

        {datos && estado !== 'bloqueado' && estado !== 'error' ? (
          <>
            {datos.periodo_finalizado ? <Alerta tipo="aviso">Estás viendo los datos de una suscripción finalizada: el período ya cerró, la información se conserva como evidencia institucional.</Alerta> : null}

            {/* Sección 1 — Barra de filtros combinados. */}
            {datos.filtro ? (
              <form className="tarjeta filtros-dashboard" role="search" aria-label="Filtrar el dashboard" noValidate onSubmit={aplicar}>
                {datos.opciones.suscripciones.length > 1 ? (
                  <Selector id="dash-sus" etiqueta="Suscripción / período" value={borrador.suscripcion_id ?? ''} onChange={(e) => setBorrador((b) => ({ ...b, suscripcion_id: e.target.value }))}>
                    {datos.opciones.suscripciones.map((s) => (
                      <option key={s.id} value={s.id}>
                        Desde {fechaDia(s.creada.slice(0, 10))} ({ESTADO_SUS[s.estado] ?? s.estado})
                      </option>
                    ))}
                  </Selector>
                ) : null}
                <Campo id="dash-desde" type="date" etiqueta="Desde" error={errorFiltro ?? undefined} value={borrador.desde ?? ''} onChange={(e) => setBorrador((b) => ({ ...b, desde: e.target.value || undefined }))} />
                <Campo id="dash-hasta" type="date" etiqueta="Hasta" value={borrador.hasta ?? ''} onChange={(e) => setBorrador((b) => ({ ...b, hasta: e.target.value || undefined }))} />
                <div className="filtros-dashboard__atajos" role="group" aria-label="Atajos de fechas">
                  <Boton variante="fantasma" onClick={() => atajo(ultimosDias(30))}>
                    Últimos 30 días
                  </Boton>
                  <Boton variante="fantasma" onClick={() => atajo(cuatrimestre())}>
                    Cuatrimestre
                  </Boton>
                  <Boton variante="fantasma" onClick={() => atajo(cicloLectivo())}>
                    Ciclo lectivo
                  </Boton>
                </div>
                <Selector id="dash-nivel" etiqueta="Nivel educativo" value={borrador.nivel_id ?? ''} onChange={(e) => setBorrador((b) => ({ ...b, nivel_id: e.target.value || undefined }))}>
                  <option value="">Todos</option>
                  {datos.opciones.niveles.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.nombre}
                    </option>
                  ))}
                </Selector>
                <Selector id="dash-juego" etiqueta="Juego" value={borrador.producto_id ?? ''} onChange={(e) => setBorrador((b) => ({ ...b, producto_id: e.target.value || undefined }))}>
                  <option value="">Todos</option>
                  {datos.opciones.juegos.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.titulo}
                    </option>
                  ))}
                </Selector>
                <Selector id="dash-docente" etiqueta="Docente" value={borrador.docente_miembro_id ?? ''} onChange={(e) => setBorrador((b) => ({ ...b, docente_miembro_id: e.target.value || undefined }))}>
                  <option value="">Todos</option>
                  {datos.opciones.docentes.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nombre}
                    </option>
                  ))}
                </Selector>
                <Selector id="dash-version" etiqueta="Versión del cuestionario" value={borrador.plantilla_id ?? ''} onChange={(e) => setBorrador((b) => ({ ...b, plantilla_id: e.target.value || undefined }))}>
                  <option value="">Todas (consolidadas)</option>
                  {datos.opciones.plantillas.map((t) => (
                    <option key={t.id} value={t.id}>
                      v{t.version} — {t.titulo}
                    </option>
                  ))}
                </Selector>
                <div className="filtros-dashboard__acciones">
                  <Boton variante="primario" type="submit" cargando={estado === 'cargando'}>
                    Aplicar Filtros
                  </Boton>
                  {hayFiltros ? (
                    <Boton variante="fantasma" onClick={restablecer}>
                      Restablecer filtros
                    </Boton>
                  ) : null}
                </div>
              </form>
            ) : null}
            {/* CU-29: extensión de CU-28 con los filtros aplicados. */}
            {escuela ? (
              <div className="exportar-dashboard">
                <ExportarReporte escuela={escuela} datos={datos} alExpirar={alExpirar} />
              </div>
            ) : null}

            {/* Sección 2 — KPIs (RN-02: alumnos = participaciones por curso, no personas). */}
            {k ? (
              <section aria-labelledby="t-kpis">
                <h2 id="t-kpis" className="visually-hidden">
                  Indicadores principales
                </h2>
                <div className="kpis-dashboard">
                  <Dato etiqueta="Sesiones áulicas">{num(k.sesiones)}</Dato>
                  <Dato etiqueta="Alumnos alcanzados*">{num(k.alumnos)}</Dato>
                  <Dato etiqueta="Horas de juego">{num(k.horas)}</Dato>
                  <Dato etiqueta="Satisfacción promedio">{k.satisfaccion_promedio === null ? '—' : `${num(k.satisfaccion_promedio)} / 5`}</Dato>
                  <Dato etiqueta="Docentes participantes">{num(k.docentes)}</Dato>
                  <Dato etiqueta="Rotación de ejemplares">{k.rotacion === null ? '—' : `${num(k.rotacion)} préstamos por ejemplar`}</Dato>
                </div>
                <p className="campo__ayuda">* Suma de participaciones por curso en cada sesión: no identifica alumnos individuales.</p>
              </section>
            ) : null}

            {vacio && !hayFiltros ? (
              // A2
              <EstadoVacio
                icono={<IconoGraficoLinea size={40} />}
                titulo="Todavía no hay sesiones registradas en este período. A medida que los docentes utilicen la ludoteca y carguen sus sesiones, las métricas del PI aparecerán aquí."
                accion={
                  <>
                    <Boton variante="primario" href={`/institucion/ludoteca/prestamos?institucion=${escuela ?? ''}`}>
                      Registrar un préstamo
                    </Boton>
                    <Boton variante="fantasma" href={`/institucion/ludoteca/cuestionario?institucion=${escuela ?? ''}`}>
                      Configurar el cuestionario del PI
                    </Boton>
                  </>
                }
              />
            ) : vacio ? (
              // A3
              <EstadoVacio
                titulo="No se encontraron registros para los filtros seleccionados"
                accion={
                  <Boton variante="fantasma" onClick={restablecer}>
                    Restablecer filtros
                  </Boton>
                }
              />
            ) : (
              <>
                {/* Sección 3 — Gráficos pedagógicos y de uso. */}
                <section aria-labelledby="t-graficos" className="seccion-dashboard">
                  <h2 id="t-graficos">Uso de la ludoteca</h2>
                  <div className="tarjeta">
                    <Evolucion datos={datos.graficos.evolucion} />
                  </div>
                  <div className="grilla-dashboard">
                    <figure className="tarjeta grafico">
                      <figcaption className="grafico__titulo">Juegos más utilizados</figcaption>
                      {datos.graficos.juegos.length === 0 ? (
                        <p className="campo__ayuda">Sin sesiones en el período.</p>
                      ) : (
                        <ul style={{ padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
                          {datos.graficos.juegos.map((j) => (
                            <BarraHorizontal
                              key={j.id}
                              etiqueta={j.titulo}
                              valor={j.sesiones}
                              maximo={Math.max(...datos.graficos.juegos.map((x) => x.sesiones))}
                              sufijo={` sesiones · ★ ${num(j.satisfaccion_promedio)}`}
                            />
                          ))}
                        </ul>
                      )}
                    </figure>
                    <figure className="tarjeta grafico">
                      <figcaption className="grafico__titulo">Habilidades blandas trabajadas</figcaption>
                      {datos.graficos.habilidades.length === 0 ? (
                        <p className="campo__ayuda">Los juegos usados todavía no tienen habilidades asociadas.</p>
                      ) : (
                        <ul style={{ padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
                          {datos.graficos.habilidades.map((h) => (
                            <BarraHorizontal key={h.nombre} etiqueta={h.nombre} valor={h.sesiones} maximo={Math.max(...datos.graficos.habilidades.map((x) => x.sesiones))} sufijo=" sesiones" />
                          ))}
                        </ul>
                      )}
                    </figure>
                    <figure className="tarjeta grafico">
                      <figcaption className="grafico__titulo">Estado de la flota física</figcaption>
                      <ul style={{ padding: 0, margin: '0 0 0.8rem', display: 'grid', gap: '0.5rem' }}>
                        {CONDICION.map((c) => (
                          <BarraHorizontal key={c.clave} etiqueta={c.etiqueta} valor={datos.graficos.flota.condicion[c.clave]} maximo={Math.max(1, ...Object.values(datos.graficos.flota.condicion))} sufijo=" ejemplares" />
                        ))}
                      </ul>
                      <p className="campo__ayuda" style={{ margin: 0 }}>
                        Préstamos del período: {datos.graficos.flota.prestamos_abiertos} abiertos · {datos.graficos.flota.prestamos_devueltos} devueltos
                      </p>
                    </figure>
                  </div>
                </section>

                {/* Sección 4 — Indicadores personalizados del PI. */}
                <section aria-labelledby="t-indicadores" className="seccion-dashboard">
                  <h2 id="t-indicadores">Indicadores del Proyecto Institucional</h2>
                  <IndicadoresPi indicadores={datos.indicadores} />
                </section>

                {/* Sección 5 — Tabla detallada (drill-down). */}
                <section aria-labelledby="t-tabla" className="seccion-dashboard">
                  <h2 id="t-tabla">Sesiones registradas</h2>
                  <div className="orden-tabla">
                    <Selector
                      id="dash-orden"
                      etiqueta="Ordenar por"
                      value={`${tabla.orden}:${tabla.dir}`}
                      onChange={(e) => {
                        const [orden, dir] = e.target.value.split(':') as [typeof tabla.orden, 'asc' | 'desc'];
                        cambiarTabla({ orden, dir, pagina: 1 });
                      }}
                    >
                      <option value="fecha:desc">Fecha (más reciente primero)</option>
                      <option value="fecha:asc">Fecha (más antigua primero)</option>
                      <option value="satisfaccion:desc">Satisfacción (mayor primero)</option>
                      <option value="satisfaccion:asc">Satisfacción (menor primero)</option>
                      <option value="alumnos:desc">Alumnos (más primero)</option>
                      <option value="duracion:desc">Duración (más larga primero)</option>
                    </Selector>
                  </div>
                  {datos.sesiones.length === 0 ? (
                    <p className="campo__ayuda">Hay préstamos en el período, pero todavía no se cargaron sesiones.</p>
                  ) : (
                    <Tabla columnas={columnas} filas={datos.sesiones} claveFila={(s) => s.id} titulo="Sesiones registradas" />
                  )}
                  <Paginacion pagina={tabla.pagina} tamanio={LIMITE} total={k?.sesiones ?? 0} onCambiar={(p) => cambiarTabla({ pagina: p })} />
                </section>
              </>
            )}
          </>
        ) : null}

        <DetalleSesion sesionId={detalle} cargar={cargarDetalle} onCerrar={() => setDetalle(null)} alExpirar={alExpirar} />
      </main>
    </>
  );
}
