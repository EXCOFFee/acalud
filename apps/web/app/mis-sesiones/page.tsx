'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, Dato, EstadoCarga, EstadoError, EstadoVacio, IconoNotas, Paginacion, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type FiltroMisSesiones, type MisSesiones } from '@/lib/api';
import { DetalleSesion, fechaDia, Puntaje } from './detalle';

const LIMITE = 20;
type Fila = MisSesiones['items'][number];

/** CU-27 (v2) · Mis Sesiones: historial propio en la escuela activa (solo lectura). */
export default function MisSesionesPage() {
  const router = useRouter();
  const [escuelas, setEscuelas] = useState<{ id: string; nombre: string }[]>([]);
  const [escuela, setEscuela] = useState<string | null>(null);
  const [datos, setDatos] = useState<MisSesiones | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'bloqueado'>('cargando');
  const [aviso, setAviso] = useState<string | null>(null);

  // Paso 3: barra de filtros (borrador) y filtros aplicados.
  const [borrador, setBorrador] = useState<FiltroMisSesiones>({});
  const [aplicados, setAplicados] = useState<FiltroMisSesiones>({});
  const [pagina, setPagina] = useState(1);
  const [errorFiltro, setErrorFiltro] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<string | null>(null);

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login?volver=/mis-sesiones'); // A6: a CU-02
        return true;
      }
      return false;
    },
    [router],
  );

  const cargar = useCallback(
    async (inst: string, f: FiltroMisSesiones, p: number): Promise<void> => {
      setEstado('cargando');
      try {
        setDatos(await api.misSesiones(inst, { ...f, pagina: p, limite: LIMITE }));
        setEstado('ok');
      } catch (err) {
        if (alExpirar(err)) return;
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setAviso(err.problema.detail ?? 'No tenés acceso a la ludoteca de esta escuela.'); // A1
          setEstado('bloqueado');
        } else setEstado('error'); // A6
      }
    },
    [alExpirar],
  );

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const inicial: FiltroMisSesiones = qs.get('producto_id') ? { producto_id: qs.get('producto_id')! } : {};
    setBorrador(inicial);
    setAplicados(inicial);
    api
      .misMembresias()
      .then((r) => {
        setEscuelas(r.escuelas);
        const propia = r.escuelas.find((e) => e.id === qs.get('institucion')) ?? r.escuelas[0];
        if (!propia) {
          setAviso('Para ver tus sesiones tenés que ser parte del plantel de una escuela con ludoteca.');
          setEstado('bloqueado');
          return;
        }
        setEscuela(propia.id);
        void cargar(propia.id, inicial, 1);
      })
      .catch((err: unknown) => {
        if (!alExpirar(err)) setEstado('error');
      });
  }, [cargar, alExpirar]);

  /** A5: cambiar de escuela recarga solo sus sesiones, sin cruzar información. */
  function cambiarEscuela(id: string): void {
    setEscuela(id);
    setBorrador({});
    setAplicados({});
    setPagina(1);
    void cargar(id, {}, 1);
  }

  function aplicar(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    if (!escuela) return;
    // A3: sin consultar si el rango está invertido.
    if (borrador.desde && borrador.hasta && borrador.desde > borrador.hasta) {
      setErrorFiltro('La fecha inicial no puede ser posterior a la fecha final');
      requestAnimationFrame(() => document.getElementById('fil-desde')?.focus());
      return;
    }
    setErrorFiltro(null);
    const f = { ...borrador, curso: borrador.curso?.trim() || undefined };
    setAplicados(f);
    setPagina(1);
    void cargar(escuela, f, 1);
  }

  function limpiar(): void {
    setBorrador({});
    setAplicados({});
    setErrorFiltro(null);
    setPagina(1);
    if (escuela) void cargar(escuela, {}, 1);
  }

  const cargarDetalle = useCallback((id: string) => api.detalleMiSesion(escuela ?? '', id), [escuela]);
  const hayFiltros = Object.values(aplicados).some((v) => v !== undefined && v !== '');
  const nueva = escuela ? `/institucion/ludoteca/sesiones/nueva?institucion=${escuela}` : '/institucion/ludoteca/sesiones/nueva';

  const columnas: ColumnaTabla<Fila>[] = [
    { clave: 'fecha', encabezado: 'Fecha', render: (s) => fechaDia(s.fecha) },
    { clave: 'juego', encabezado: 'Juego', render: (s) => s.titulo },
    { clave: 'curso', encabezado: 'Curso', render: (s) => s.curso },
    { clave: 'alumnos', encabezado: 'Alumnos', render: (s) => s.alumnos, alinear: 'derecha' },
    { clave: 'duracion', encabezado: 'Minutos', render: (s) => s.duracion, alinear: 'derecha' },
    { clave: 'satisfaccion', encabezado: 'Satisfacción', render: (s) => <Puntaje n={s.satisfaccion} /> },
    { clave: 'version', encabezado: 'Cuestionario', render: (s) => `v${s.version}` },
    {
      clave: 'accion',
      encabezado: 'Acción',
      render: (s) => (
        <Boton variante="fantasma" onClick={() => setDetalle(s.id)} aria-label={`Ver detalle de la sesión del ${fechaDia(s.fecha)} con ${s.titulo}`}>
          Ver Detalle
        </Boton>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main className="contenedor" style={{ paddingTop: '1.6rem', maxWidth: '1000px' }}>
        <p className="eyebrow">Módulo Ludotecas</p>
        <h1 style={{ fontSize: 'clamp(1.6rem, 5vw, 2.3rem)', margin: '0.3rem 0 1rem' }}>Mis Sesiones</h1>

        {escuelas.length > 1 && escuela ? (
          <Selector id="mis-escuela" etiqueta="Escuela" value={escuela} onChange={(e) => cambiarEscuela(e.target.value)}>
            {escuelas.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nombre}
              </option>
            ))}
          </Selector>
        ) : null}

        {estado === 'bloqueado' ? <Alerta tipo="aviso">{aviso}</Alerta> : null}
        {estado === 'error' ? (
          <EstadoError
            titulo="No pudimos cargar tu historial de sesiones en este momento"
            accion={
              <Boton variante="primario" onClick={() => escuela && void cargar(escuela, aplicados, pagina)}>
                Reintentar
              </Boton>
            }
          />
        ) : null}

        {datos && estado !== 'bloqueado' && estado !== 'error' ? (
          <>
            {/* Paso 3: tarjetas de resumen (recalculadas con los filtros). */}
            <div className="resumen-sesiones">
              <Dato etiqueta="Sesiones registradas">{datos.resumen.total}</Dato>
              <Dato etiqueta="Juegos distintos">{datos.resumen.juegos}</Dato>
              <Dato etiqueta="Satisfacción promedio">{datos.resumen.satisfaccion_promedio === null ? '—' : `${datos.resumen.satisfaccion_promedio.toLocaleString('es-AR')} / 5`}</Dato>
            </div>

            {datos.carga_habilitada ? (
              <p>
                <Boton variante="primario" href={nueva}>
                  Cargar Nueva Sesión
                </Boton>
              </p>
            ) : null}

            {datos.resumen.total === 0 && !hayFiltros && estado === 'ok' ? (
              // A2
              <EstadoVacio
                icono={<IconoNotas size={40} />}
                titulo="Aún no registraste sesiones áulicas en esta ludoteca"
                accion={
                  <>
                    {datos.carga_habilitada ? (
                      <Boton variante="primario" href={nueva}>
                        Cargar Mi Primera Sesión
                      </Boton>
                    ) : null}
                    <Boton variante="fantasma" href="/institucion/ludoteca">
                      Ver Juegos Disponibles
                    </Boton>
                  </>
                }
              />
            ) : (
              <>
                <form className="tarjeta filtros-sesiones" role="search" aria-label="Filtrar sesiones" noValidate onSubmit={aplicar}>
                  {errorFiltro ? <Alerta tipo="error">{errorFiltro}</Alerta> : null}
                  <Campo id="fil-desde" type="date" etiqueta="Desde" value={borrador.desde ?? ''} onChange={(e) => setBorrador((x) => ({ ...x, desde: e.target.value || undefined }))} />
                  <Campo id="fil-hasta" type="date" etiqueta="Hasta" value={borrador.hasta ?? ''} onChange={(e) => setBorrador((x) => ({ ...x, hasta: e.target.value || undefined }))} />
                  <Selector id="fil-juego" etiqueta="Juego" value={borrador.producto_id ?? ''} onChange={(e) => setBorrador((x) => ({ ...x, producto_id: e.target.value || undefined }))}>
                    <option value="">Todos</option>
                    {datos.juegos.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.titulo}
                      </option>
                    ))}
                  </Selector>
                  <Campo id="fil-curso" type="search" etiqueta="Curso / División" autoComplete="off" value={borrador.curso ?? ''} onChange={(e) => setBorrador((x) => ({ ...x, curso: e.target.value || undefined }))} />
                  <div className="filtros-sesiones__acciones">
                    <Boton variante="primario" type="submit">
                      Aplicar Filtros
                    </Boton>
                    {hayFiltros ? (
                      <Boton variante="fantasma" onClick={limpiar}>
                        Limpiar filtros
                      </Boton>
                    ) : null}
                  </div>
                </form>

                {estado === 'cargando' ? <EstadoCarga>Cargando…</EstadoCarga> : null}
                {estado === 'ok' && datos.items.length === 0 ? (
                  // A3
                  <EstadoVacio
                    titulo="No se encontraron sesiones con los criterios seleccionados"
                    accion={
                      <Boton variante="fantasma" onClick={limpiar}>
                        Limpiar filtros
                      </Boton>
                    }
                  />
                ) : null}
                {estado === 'ok' && datos.items.length > 0 ? (
                  <>
                    {/* RNF-01: tarjetas en el celular, tabla en escritorio. */}
                    <ul className="tarjetas-sesiones solo-angosto">
                      {datos.items.map((s) => (
                        <li key={s.id} className="tarjeta">
                          <p style={{ margin: 0, fontWeight: 700 }}>{s.titulo}</p>
                          <p className="campo__ayuda" style={{ margin: '0.2rem 0 0.6rem' }}>
                            {fechaDia(s.fecha)} · {s.curso} · cuestionario v{s.version}
                          </p>
                          <p style={{ margin: '0 0 0.6rem' }}>
                            {s.alumnos} alumnos · {s.duracion} min · <Puntaje n={s.satisfaccion} />
                          </p>
                          <Boton variante="fantasma" onClick={() => setDetalle(s.id)} aria-label={`Ver detalle de la sesión del ${fechaDia(s.fecha)} con ${s.titulo}`}>
                            Ver Detalle
                          </Boton>
                        </li>
                      ))}
                    </ul>
                    <div className="solo-ancho">
                      <Tabla columnas={columnas} filas={datos.items} claveFila={(s) => s.id} titulo="Mis sesiones" />
                    </div>
                    <Paginacion
                      pagina={pagina}
                      tamanio={LIMITE}
                      total={datos.resumen.total}
                      onCambiar={(p) => {
                        setPagina(p);
                        if (escuela) void cargar(escuela, aplicados, p);
                      }}
                    />
                  </>
                ) : null}
              </>
            )}
          </>
        ) : estado === 'cargando' ? (
          <EstadoCarga>Cargando…</EstadoCarga>
        ) : null}

        {escuela ? <DetalleSesion sesionId={detalle} cargar={cargarDetalle} onCerrar={() => setDetalle(null)} alExpirar={alExpirar} /> : null}
      </main>
    </>
  );
}
