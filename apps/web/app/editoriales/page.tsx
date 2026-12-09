'use client';

import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useId, useState } from 'react';
import { BotonFavorito } from '@/components/favorito-boton';
import { SiteNav } from '@/components/site-nav';
import { Boton, EstadoCarga, EstadoError, EstadoVacio, IconoEdificio } from '@/components/ui';
import { api, type EditorialResumen, type EtiquetaCatalogo, type FavoritoResumen } from '@/lib/api';
import { juegosTexto, ROTULO_ALIADA, ROTULO_PROPIA } from './formato';

interface Filtro {
  q: string;
  nivel: string;
}

/** CU-08 · tarjeta del directorio (paso 3). El título es el único enlace y cubre la tarjeta. */
function TarjetaEditorial({
  editorial: e,
  favoritoId,
  onFavorito,
}: {
  editorial: EditorialResumen;
  favoritoId: string | null;
  onFavorito: (id: string | null) => void;
}) {
  return (
    <article className="tarjeta-juego tarjeta-editorial">
      <div className="tarjeta-editorial__logo">
        {e.logo_url ? <img src={e.logo_url} alt="" loading="lazy" /> : <IconoEdificio size={40} />}
      </div>
      <header className="tarjeta-juego__cabecera">
        <p>
          <span className={`chip ${e.propia ? 'chip--marca' : 'chip--neutra'}`}>{e.propia ? ROTULO_PROPIA : ROTULO_ALIADA}</span>
        </p>
        <h2 className="juego__nombre">
          <Link className="card-link" href={`/editoriales/ver?slug=${encodeURIComponent(e.slug)}`}>
            {e.nombre}
          </Link>
        </h2>
      </header>
      <div className="tarjeta-juego__cuerpo">
        {e.descripcion ? <p className="tarjeta-editorial__extracto">{e.descripcion}</p> : null}
        <p className="juego__meta">{juegosTexto(e.juegos_activos)}</p>
      </div>
      <footer className="tarjeta-juego__pie">
        <span className="tarjeta-editorial__ver" aria-hidden="true">
          Ver editorial y juegos →
        </span>
        <BotonFavorito tipo="editorial" itemId={e.id} favoritoId={favoritoId} onCambio={onFavorito} />
      </footer>
    </article>
  );
}

/** CU-08 (v2) · Directorio de Editoriales Aliadas. Público y de solo lectura. */
export default function EditorialesPage() {
  const uid = useId();
  const [niveles, setNiveles] = useState<EtiquetaCatalogo[]>([]);
  const [borrador, setBorrador] = useState<Filtro>({ q: '', nivel: '' });
  const [aplicado, setAplicado] = useState<Filtro | null>(null);
  const [editoriales, setEditoriales] = useState<EditorialResumen[]>([]);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [favoritos, setFavoritos] = useState<FavoritoResumen[]>([]);

  // Paso 1: filtros de la URL (para volver atrás sin perderlos), niveles y favoritos.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const inicial = { q: p.get('q') ?? '', nivel: p.get('nivel') ?? '' };
    setBorrador(inicial);
    setAplicado(inicial);
    api.verFiltrosCatalogo().then((f) => setNiveles(f.niveles)).catch(() => setNiveles([]));
    api.favoritosSiHaySesion().then(setFavoritos).catch(() => setFavoritos([]));
  }, []);

  const consultar = useCallback((f: Filtro) => {
    setEstado('cargando');
    api
      .listarEditoriales({ q: f.q.trim() || undefined, nivel: f.nivel ? [f.nivel] : undefined })
      .then((r) => {
        setEditoriales(r);
        setEstado('ok');
      })
      .catch(() => setEstado('error')); // A5
  }, []);

  useEffect(() => {
    if (aplicado === null) return;
    const p = new URLSearchParams();
    if (aplicado.q.trim()) p.set('q', aplicado.q.trim());
    if (aplicado.nivel) p.set('nivel', aplicado.nivel);
    const cola = p.toString();
    window.history.replaceState(null, '', cola ? `?${cola}` : window.location.pathname);
    consultar(aplicado);
  }, [aplicado, consultar]);

  function enviar(ev: FormEvent<HTMLFormElement>): void {
    ev.preventDefault();
    setAplicado({ ...borrador });
  }

  function verTodas(): void {
    const vacio = { q: '', nivel: '' };
    setBorrador(vacio);
    setAplicado(vacio);
  }

  const hayFiltro = aplicado !== null && (aplicado.q.trim() !== '' || aplicado.nivel !== '');

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.5rem' }}>
        <p className="eyebrow">Editoriales</p>
        <h1 style={{ fontSize: 'clamp(1.9rem, 5vw, 2.8rem)', margin: '0.3rem 0 0.2rem' }}>Editoriales argentinas aliadas</h1>
        <p style={{ color: 'var(--tinta-suave)', maxWidth: '60ch', margin: 0 }}>
          Conocé a las editoriales de juegos de mesa que forman parte de Acalud, junto con nuestra línea propia. Todos sus juegos se
          compran acá, en un solo carrito.
        </p>

        <form className="filtros editoriales-filtros" onSubmit={enviar} role="search" aria-label="Buscar editoriales">
          <div className="campo">
            <label htmlFor={`${uid}-q`}>Nombre de la editorial</label>
            <input
              id={`${uid}-q`}
              type="search"
              maxLength={100}
              placeholder="Ej.: Pulga Escapista"
              value={borrador.q}
              onChange={(e) => setBorrador((b) => ({ ...b, q: e.target.value }))}
            />
          </div>
          <div className="campo">
            <label htmlFor={`${uid}-nivel`}>Nivel educativo</label>
            <select id={`${uid}-nivel`} value={borrador.nivel} onChange={(e) => setBorrador((b) => ({ ...b, nivel: e.target.value }))}>
              <option value="">Todos los niveles</option>
              {niveles.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.nombre}
                </option>
              ))}
            </select>
          </div>
          <button className="boton boton--primario" type="submit">
            Buscar
          </button>
        </form>

        {estado === 'cargando' ? <EstadoCarga>Cargando editoriales…</EstadoCarga> : null}
        {estado === 'error' ? (
          <EstadoError
            titulo="No pudimos cargar las editoriales en este momento"
            accion={
              <Boton variante="primario" onClick={() => aplicado && consultar(aplicado)}>
                Reintentar
              </Boton>
            }
          />
        ) : null}
        {estado === 'ok' && editoriales.length === 0 ? (
          <EstadoVacio
            icono={<IconoEdificio size={40} />}
            titulo={hayFiltro ? 'No encontramos editoriales con ese criterio' : 'Pronto tendremos nuevas editoriales aliadas'}
            accion={
              hayFiltro ? (
                <Boton variante="fantasma" onClick={verTodas}>
                  Ver todas las editoriales
                </Boton>
              ) : undefined
            }
          />
        ) : null}

        {estado === 'ok' && editoriales.length > 0 ? (
          <>
            <p className="catalogo-barra__total" role="status">
              {editoriales.length === 1 ? '1 editorial' : `${editoriales.length} editoriales`}
            </p>
            <ul className="catalogo-grid catalogo-grid--lista">
              {editoriales.map((e) => (
                <li key={e.id}>
                  <TarjetaEditorial
                    editorial={e}
                    favoritoId={favoritos.find((f) => f.tipo === 'editorial_partner' && f.item_id === e.id)?.id ?? null}
                    onFavorito={(id) =>
                      setFavoritos((actual) => {
                        const resto = actual.filter((f) => !(f.tipo === 'editorial_partner' && f.item_id === e.id));
                        return id === null
                          ? resto
                          : [...resto, { id, tipo: 'editorial_partner' as const, item_id: e.id, titulo: e.nombre, creado_en: '' }];
                      })
                    }
                  />
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </main>
    </>
  );
}
