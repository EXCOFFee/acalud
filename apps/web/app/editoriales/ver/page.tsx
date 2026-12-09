'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useState } from 'react';
import { BotonFavorito } from '@/components/favorito-boton';
import { SiteNav } from '@/components/site-nav';
import { TarjetaJuego } from '@/components/tarjeta-juego';
import { Boton, EstadoCarga, EstadoError, EstadoVacio, IconoEdificio, Paginacion } from '@/components/ui';
import { api, ApiError, type EditorialDetalle, type FavoritoResumen, type FiltrosCatalogo, type ListadoJuegos } from '@/lib/api';
import { ERROR_CATALOGO, SIN_RESULTADOS } from '@/app/catalogo/formato';
import { juegosTexto, NO_DISPONIBLE, PROXIMAMENTE, ROTULO_ALIADA, ROTULO_PROPIA } from '../formato';

interface FiltroLocal {
  nivel: string[];
  habilidad: string[];
  conStock: boolean;
  pagina: number;
}
const SIN_FILTRO: FiltroLocal = { nivel: [], habilidad: [], conStock: false, pagina: 1 };

/** CU-08 (v2) · Perfil de una editorial y su catálogo integrado (pasos 5–7). */
export default function EditorialPerfilPage() {
  const uid = useId();
  const [editorial, setEditorial] = useState<EditorialDetalle | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'no-disponible' | 'error'>('cargando');
  const [maestros, setMaestros] = useState<FiltrosCatalogo | null>(null);
  const [filtro, setFiltro] = useState<FiltroLocal>(SIN_FILTRO);
  const [juegos, setJuegos] = useState<ListadoJuegos | null>(null);
  const [estadoJuegos, setEstadoJuegos] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [favoritos, setFavoritos] = useState<FavoritoResumen[]>([]);

  const cargarEditorial = useCallback(() => {
    const slug = new URLSearchParams(window.location.search).get('slug');
    if (!slug) {
      setEstado('no-disponible');
      return;
    }
    setEstado('cargando');
    api
      .verEditorial(slug)
      .then((e) => {
        setEditorial(e);
        setEstado('ok');
        document.title = `${e.nombre} · Editoriales · Acalud`;
      })
      .catch((err: unknown) => setEstado(err instanceof ApiError && err.status === 404 ? 'no-disponible' : 'error')); // A3 / A5
  }, []);

  useEffect(() => {
    cargarEditorial();
    api.verFiltrosCatalogo().then(setMaestros).catch(() => setMaestros(null));
    api.favoritosSiHaySesion().then(setFavoritos).catch(() => setFavoritos([]));
  }, [cargarEditorial]);

  const editorialId = editorial?.id;
  const hayJuegos = (editorial?.juegos_activos ?? 0) > 0;

  const cargarJuegos = useCallback(() => {
    if (!editorialId) return;
    setEstadoJuegos('cargando');
    api
      .listarJuegos({
        editorial: [editorialId],
        nivel: filtro.nivel.length > 0 ? filtro.nivel : undefined,
        habilidad: filtro.habilidad.length > 0 ? filtro.habilidad : undefined,
        con_stock: filtro.conStock || undefined,
        pagina: filtro.pagina,
      })
      .then((r) => {
        setJuegos(r);
        setEstadoJuegos('ok');
      })
      .catch(() => setEstadoJuegos('error'));
  }, [editorialId, filtro]);

  useEffect(() => {
    if (hayJuegos) cargarJuegos();
  }, [hayJuegos, cargarJuegos]);

  function alternar(clave: 'nivel' | 'habilidad', valor: string, marcado: boolean): void {
    setFiltro((f) => ({ ...f, pagina: 1, [clave]: marcado ? [...f[clave], valor] : f[clave].filter((v) => v !== valor) }));
  }

  const hayFiltro = filtro.nivel.length > 0 || filtro.habilidad.length > 0 || filtro.conStock;
  const favoritoEditorial = editorial ? favoritos.find((f) => f.tipo === 'editorial_partner' && f.item_id === editorial.id)?.id ?? null : null;

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2rem' }}>
        <p>
          <Link className="enlace-volver" href="/editoriales">
            ← Editoriales aliadas
          </Link>
        </p>

        {estado === 'cargando' ? <EstadoCarga>Cargando editorial…</EstadoCarga> : null}
        {estado === 'error' ? (
          <EstadoError
            titulo="No pudimos cargar la editorial en este momento"
            accion={
              <Boton variante="primario" onClick={cargarEditorial}>
                Reintentar
              </Boton>
            }
          />
        ) : null}
        {estado === 'no-disponible' ? (
          <EstadoVacio
            icono={<IconoEdificio size={40} />}
            titulo={NO_DISPONIBLE}
            accion={
              <Boton variante="primario" href="/editoriales">
                Volver a Editoriales Aliadas
              </Boton>
            }
          />
        ) : null}

        {estado === 'ok' && editorial ? (
          <>
            <header className="perfil-editorial">
              <div className="tarjeta-editorial__logo perfil-editorial__logo">
                {editorial.logo_url ? <img src={editorial.logo_url} alt={`Logotipo de ${editorial.nombre}`} /> : <IconoEdificio size={48} />}
              </div>
              <div className="perfil-editorial__texto">
                <p>
                  <span className={`chip ${editorial.propia ? 'chip--marca' : 'chip--neutra'}`}>
                    {editorial.propia ? ROTULO_PROPIA : ROTULO_ALIADA}
                  </span>
                </p>
                <h1 style={{ fontSize: 'clamp(1.9rem, 5vw, 2.8rem)', margin: '0.3rem 0' }}>{editorial.nombre}</h1>
                {editorial.descripcion ? <p className="perfil-editorial__descripcion">{editorial.descripcion}</p> : null}
                <p className="juego__meta">{juegosTexto(editorial.juegos_activos)}</p>
                <div className="perfil-editorial__acciones">
                  <BotonFavorito
                    tipo="editorial"
                    itemId={editorial.id}
                    favoritoId={favoritoEditorial}
                    onCambio={(id) =>
                      setFavoritos((actual) => {
                        const resto = actual.filter((f) => !(f.tipo === 'editorial_partner' && f.item_id === editorial.id));
                        return id === null
                          ? resto
                          : [...resto, { id, tipo: 'editorial_partner' as const, item_id: editorial.id, titulo: editorial.nombre, creado_en: '' }];
                      })
                    }
                  />
                  <span className="juego__meta">Guardar editorial en favoritos</span>
                </div>
              </div>
            </header>

            {!hayJuegos ? (
              <p className="aviso-editorial" role="status">
                {PROXIMAMENTE}
              </p>
            ) : (
              <section aria-labelledby={`${uid}-juegos`} className="editorial-juegos">
                <h2 id={`${uid}-juegos`} style={{ margin: '1.5rem 0 0.5rem' }}>
                  Juegos de {editorial.nombre}
                </h2>

                <form className="editorial-filtros" aria-label="Filtrar los juegos de la editorial" onSubmit={(e) => e.preventDefault()}>
                  {maestros && maestros.niveles.length > 0 ? (
                    <fieldset className="grupo-chips">
                      <legend>Nivel educativo</legend>
                      {maestros.niveles.map((n) => (
                        <label key={n.id} className="chip-opcion">
                          <input type="checkbox" checked={filtro.nivel.includes(n.id)} onChange={(e) => alternar('nivel', n.id, e.target.checked)} />
                          {n.nombre}
                        </label>
                      ))}
                    </fieldset>
                  ) : null}
                  {maestros && maestros.habilidades.length > 0 ? (
                    <fieldset className="grupo-chips">
                      <legend>Habilidades blandas</legend>
                      {maestros.habilidades.map((h) => (
                        <label key={h.id} className="chip-opcion">
                          <input type="checkbox" checked={filtro.habilidad.includes(h.id)} onChange={(e) => alternar('habilidad', h.id, e.target.checked)} />
                          {h.nombre}
                        </label>
                      ))}
                    </fieldset>
                  ) : null}
                  <label className="chip-opcion">
                    <input type="checkbox" checked={filtro.conStock} onChange={(e) => setFiltro((f) => ({ ...f, pagina: 1, conStock: e.target.checked }))} />
                    Solo con stock disponible
                  </label>
                  {hayFiltro ? (
                    <button type="button" className="boton boton--fantasma" onClick={() => setFiltro(SIN_FILTRO)}>
                      Limpiar filtros
                    </button>
                  ) : null}
                </form>

                {estadoJuegos === 'cargando' ? <EstadoCarga>Cargando juegos…</EstadoCarga> : null}
                {estadoJuegos === 'error' ? (
                  <EstadoError
                    titulo={ERROR_CATALOGO}
                    accion={
                      <Boton variante="primario" onClick={cargarJuegos}>
                        Reintentar
                      </Boton>
                    }
                  />
                ) : null}
                {estadoJuegos === 'ok' && juegos?.datos.length === 0 ? <EstadoVacio titulo={SIN_RESULTADOS} /> : null}
                {estadoJuegos === 'ok' && juegos && juegos.datos.length > 0 ? (
                  <>
                    <ul className="catalogo-grid catalogo-grid--lista">
                      {juegos.datos.map((j) => (
                        <li key={j.id}>
                          <TarjetaJuego
                            juego={j}
                            nivelTitulo="h3"
                            favoritoId={favoritos.find((f) => f.tipo === 'product' && f.item_id === j.id)?.id ?? null}
                            onFavorito={(id) =>
                              setFavoritos((actual) => {
                                const resto = actual.filter((f) => !(f.tipo === 'product' && f.item_id === j.id));
                                return id === null ? resto : [...resto, { id, tipo: 'product' as const, item_id: j.id, titulo: j.nombre, creado_en: '' }];
                              })
                            }
                          />
                        </li>
                      ))}
                    </ul>
                    <Paginacion
                      pagina={juegos.paginacion.pagina}
                      tamanio={juegos.paginacion.tamanio}
                      total={juegos.paginacion.total}
                      onCambiar={(pagina) => {
                        setFiltro((f) => ({ ...f, pagina }));
                        document.getElementById(`${uid}-juegos`)?.scrollIntoView({ block: 'start' });
                      }}
                    />
                  </>
                ) : null}
              </section>
            )}
          </>
        ) : null}
      </main>
    </>
  );
}
