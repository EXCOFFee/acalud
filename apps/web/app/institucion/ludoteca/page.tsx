'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, EstadoCarga, Interruptor, Selector } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type CatalogoLudoteca } from '@/lib/api';
import { ES_MOVIL } from '@/lib/plataforma';
import { FichaJuegoLudoteca } from './ficha';
import { semaforo } from './semaforo';

const VOLVER = '/institucion/ludoteca';
const FILTRO_VACIO = { q: '', nivel_id: '', materia_id: '', habilidad_id: '', duracion_max: '', jugadores: '' };

/** CU-22 (v2) · Catálogo de Ludoteca (Docente y Encargado). Mobile-first (RNF-01). */
export default function LudotecaPage() {
  const router = useRouter();
  const [escuelas, setEscuelas] = useState<{ id: string; nombre: string; rol: string }[] | null>(null);
  const [escuela, setEscuela] = useState<string | null>(null);
  const [filtro, setFiltro] = useState(FILTRO_VACIO);
  const [aplicado, setAplicado] = useState(FILTRO_VACIO);
  const [soloDisponibles, setSoloDisponibles] = useState(false);
  const [vista, setVista] = useState<CatalogoLudoteca | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'sin-acceso'>('cargando');
  const [aviso, setAviso] = useState<{ texto: string; invitacion: boolean } | null>(null);
  const [producto, setProducto] = useState<string | null>(null);

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/login?volver=${VOLVER}`); // A6
        return true;
      }
      return false;
    },
    [router],
  );

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    setProducto(qs.get('producto'));
    api
      .misMembresias()
      .then((r) => {
        setEscuelas(r.escuelas);
        if (r.escuelas.length === 0) {
          setAviso({ texto: 'Todavía no formás parte de ninguna escuela con ludoteca.', invitacion: false });
          setEstado('sin-acceso');
          return;
        }
        const pedida = qs.get('institucion');
        setEscuela(r.escuelas.some((e) => e.id === pedida) ? pedida : r.escuelas[0]!.id);
      })
      .catch((err: unknown) => {
        if (!alExpirar(err)) setEstado('error');
      });
  }, [alExpirar]);

  const cargar = useCallback(async (): Promise<void> => {
    if (!escuela) return;
    setEstado('cargando');
    try {
      setVista(
        await api.catalogoLudoteca(escuela, {
          q: aplicado.q.trim() || undefined,
          nivel_id: aplicado.nivel_id || undefined,
          materia_id: aplicado.materia_id || undefined,
          habilidad_id: aplicado.habilidad_id || undefined,
          duracion_max: aplicado.duracion_max ? Number(aplicado.duracion_max) : undefined,
          jugadores: aplicado.jugadores ? Number(aplicado.jugadores) : undefined,
          solo_disponibles: soloDisponibles,
        }),
      );
      setEstado('ok');
    } catch (err) {
      if (alExpirar(err)) return;
      if (err instanceof ApiError && err.status === 403) {
        setAviso({ texto: err.problema.detail ?? 'No tenés acceso a esta ludoteca.', invitacion: err.problema.type === 'urn:acalud:problema:invitacion-pendiente' }); // A1
        setEstado('sin-acceso');
      } else setEstado('error');
    }
  }, [escuela, aplicado, soloDisponibles, alExpirar]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (!escuela) return;
    const qs = new URLSearchParams();
    if (escuelas && escuelas.length > 1) qs.set('institucion', escuela);
    if (producto) qs.set('producto', producto);
    window.history.replaceState(null, '', qs.toString() ? `${VOLVER}?${qs.toString()}` : VOLVER);
  }, [escuela, escuelas, producto]);

  const limpiar = (): void => {
    setFiltro(FILTRO_VACIO);
    setAplicado(FILTRO_VACIO);
    setSoloDisponibles(false);
  };

  const suspendida = vista && vista.estado_suscripcion !== null && !vista.prestamos_habilitados && vista.juegos.length > 0;
  const sinLudoteca = vista && (vista.estado_suscripcion === null || !['active', 'past_due', 'cancellation_requested', 'retrieving'].includes(vista.estado_suscripcion));
  const hayFiltros = soloDisponibles || Object.values(aplicado).some(Boolean);

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '1.6rem' }}>
        <p className="eyebrow">Módulo Ludotecas</p>
        <h1 style={{ fontSize: 'clamp(1.6rem, 5vw, 2.3rem)', margin: '0.3rem 0 1rem' }}>Catálogo de Ludoteca</h1>

        {vista && escuela ? (
          // CU-26 / CU-27 paso 1: docentes y encargados en rol áulico.
          <p style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            <Link className="boton boton--primario" href={`/institucion/ludoteca/sesiones/nueva?institucion=${escuela}`}>
              Cargar Sesión de Uso
            </Link>
            <Link className="boton boton--fantasma" href={`/mis-sesiones?institucion=${escuela}`}>
              Mis Sesiones
            </Link>
          </p>
        ) : null}
        {vista?.rol === 'encargado' && escuela ? (
          <p style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            <Link className="boton boton--fantasma" href={`/institucion/ludoteca/prestamos?institucion=${escuela}`}>
              Préstamos de Ludoteca
            </Link>
            {/* CU-25 paso 1 y CU-28 paso 1: el cuestionario y el dashboard completo son de la web (V99). */}
            {ES_MOVIL ? null : (
              <>
                <Link className="boton boton--fantasma" href={`/institucion/ludoteca/cuestionario?institucion=${escuela}`}>
                  Configuración del PI — Cuestionario de Sesiones
                </Link>
                <Link className="boton boton--fantasma" href={`/institucion/dashboard?institucion=${escuela}`}>
                  Dashboard y Reportes del PI
                </Link>
              </>
            )}
            {/* CU-19 paso 1 */}
            <Link className="boton boton--fantasma" href={`/institucion/ludoteca/servicios?institucion=${escuela}`}>
              Soporte y Servicios
            </Link>
          </p>
        ) : null}

        {escuelas && escuelas.length > 1 && escuela ? (
          // A5: selector de establecimiento.
          <div style={{ maxWidth: '24rem' }}>
            <Selector
              id="lud_escuela"
              etiqueta="Establecimiento"
              value={escuela}
              onChange={(e) => {
                setProducto(null);
                setEscuela(e.target.value);
              }}
            >
              {escuelas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </Selector>
          </div>
        ) : null}

        {estado === 'sin-acceso' && aviso ? (
          <Alerta tipo="aviso">
            {aviso.texto} {aviso.invitacion ? <Link href="/invitaciones">Ver mis invitaciones</Link> : null}
          </Alerta>
        ) : null}
        {estado === 'error' ? (
          // A6
          <Alerta tipo="error">
            No pudimos actualizar la disponibilidad en este momento.{' '}
            <Boton variante="fantasma" onClick={() => void cargar()}>
              Reintentar
            </Boton>
          </Alerta>
        ) : null}

        {escuela && producto && vista ? (
          <FichaJuegoLudoteca institucionId={escuela} productoId={producto} onVolver={() => setProducto(null)} />
        ) : null}

        {!producto ? (
          <>
            {estado === 'cargando' ? <EstadoCarga>Cargando la ludoteca…</EstadoCarga> : null}
            {estado === 'ok' && vista ? (
              sinLudoteca ? (
                // A2
                <div className="tarjeta">
                  <p style={{ marginTop: 0 }}>La ludoteca escolar aún no se encuentra activa.</p>
                  {vista.rol === 'encargado' && ES_MOVIL ? (
                    <p className="campo__ayuda" style={{ margin: 0 }}>
                      Las cotizaciones y la suscripción se gestionan desde la web de Acalud.
                    </p>
                  ) : vista.rol === 'encargado' ? (
                    <Link className="boton boton--primario" href="/institucion/suscripcion">
                      Ver cotizaciones y suscripción
                    </Link>
                  ) : (
                    <p className="campo__ayuda" style={{ margin: 0 }}>
                      Consultá con la Dirección o con el Encargado de Ludoteca.
                    </p>
                  )}
                </div>
              ) : vista.en_preparacion ? (
                <Alerta tipo="aviso">Tu suscripción está activa y el envío inicial de ejemplares está en preparación.</Alerta>
              ) : (
                <>
                  {suspendida ? (
                    // A3
                    <Alerta tipo="aviso">
                      Los préstamos de la ludoteca se encuentran suspendidos temporalmente
                      {vista.estado_suscripcion === 'past_due' ? ' hasta regularizar la situación administrativa.' : ' por el proceso de retiro de ejemplares.'}
                    </Alerta>
                  ) : null}
                  <search>
                    <form
                      aria-label="Buscar en la ludoteca"
                      onSubmit={(e) => {
                        e.preventDefault();
                        setAplicado({ ...filtro });
                      }}
                      className="filtros-ludoteca"
                    >
                      <Campo id="lud_q" name="q" etiqueta="Buscar por título" type="search" autoComplete="off" value={filtro.q} onChange={(e) => setFiltro((f) => ({ ...f, q: e.target.value }))} />
                      <Selector id="lud_nivel" name="nivel_id" etiqueta="Nivel" value={filtro.nivel_id} onChange={(e) => setFiltro((f) => ({ ...f, nivel_id: e.target.value }))}>
                        <option value="">Todos</option>
                        {vista.opciones.niveles.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.nombre}
                          </option>
                        ))}
                      </Selector>
                      <Selector id="lud_materia" name="materia_id" etiqueta="Materia / Área" value={filtro.materia_id} onChange={(e) => setFiltro((f) => ({ ...f, materia_id: e.target.value }))}>
                        <option value="">Todas</option>
                        {vista.opciones.materias.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.nombre}
                          </option>
                        ))}
                      </Selector>
                      <Selector id="lud_hab" name="habilidad_id" etiqueta="Habilidad blanda" value={filtro.habilidad_id} onChange={(e) => setFiltro((f) => ({ ...f, habilidad_id: e.target.value }))}>
                        <option value="">Todas</option>
                        {vista.opciones.habilidades.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.nombre}
                          </option>
                        ))}
                      </Selector>
                      <Campo id="lud_dur" name="duracion_max" etiqueta="Duración máx. (min)" type="number" min={1} inputMode="numeric" value={filtro.duracion_max} onChange={(e) => setFiltro((f) => ({ ...f, duracion_max: e.target.value }))} />
                      <Campo id="lud_jug" name="jugadores" etiqueta="Jugadores" type="number" min={1} inputMode="numeric" value={filtro.jugadores} onChange={(e) => setFiltro((f) => ({ ...f, jugadores: e.target.value }))} />
                      <div className="filtros-ludoteca__acciones">
                        <Boton variante="fantasma" type="submit">
                          Buscar
                        </Boton>
                      </div>
                    </form>
                  </search>
                  <div style={{ margin: '0.4rem 0 1rem' }}>
                    <Interruptor id="lud_solo" etiqueta="Solo disponibles ahora" marcado={soloDisponibles} onCambiar={setSoloDisponibles} />
                  </div>

                  {vista.juegos.length === 0 ? (
                    // A4
                    <div className="tarjeta">
                      <p style={{ marginTop: 0 }}>No encontramos juegos en tu ludoteca con los filtros seleccionados.</p>
                      {hayFiltros ? (
                        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                          <Boton variante="fantasma" onClick={limpiar}>
                            Limpiar filtros
                          </Boton>
                          {soloDisponibles ? (
                            <Boton variante="fantasma" onClick={() => setSoloDisponibles(false)}>
                              Ver también los prestados
                            </Boton>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <ul className="grilla-ludoteca" aria-label="Juegos de la ludoteca">
                      {vista.juegos.map((j) => {
                        const s = semaforo(j);
                        return (
                          <li key={j.producto_id} className="tarjeta tarjeta-juego">
                            {j.imagen_url ? <img src={j.imagen_url} alt="" width={320} height={180} loading="lazy" className="tarjeta-juego__imagen" /> : null}
                            <h2 className="tarjeta-juego__titulo">
                              <button type="button" className="tarjeta-juego__enlace" onClick={() => setProducto(j.producto_id)}>
                                {j.titulo}
                              </button>
                            </h2>
                            {j.editorial ? <p className="campo__ayuda" style={{ margin: 0 }}>{j.editorial}</p> : null}
                            <p className="tarjeta-juego__etiquetas">{[...j.niveles, ...j.habilidades].join(' · ')}</p>
                            <p className="campo__ayuda" style={{ margin: 0 }}>
                              {[
                                j.duracion_minutos ? `${j.duracion_minutos}\u00a0min` : null,
                                j.edad_min ? `${j.edad_min}${j.edad_max ? `–${j.edad_max}` : '+'} años` : null,
                                j.jugadores_min ? `${j.jugadores_min}${j.jugadores_max ? `–${j.jugadores_max}` : '+'} jugadores` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                            <p className={s.clase}>
                              {s.texto} <span className="campo__ayuda">(de {j.total})</span>
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              )
            ) : null}
          </>
        ) : null}
      </main>
    </>
  );
}
