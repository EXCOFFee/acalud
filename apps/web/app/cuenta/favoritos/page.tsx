'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Boton, EstadoCarga, EstadoError, EstadoVacio, IconoFavorito, Insignia, Tabs, useToast } from '@/components/ui';
import { FAVORITO_ELIMINADO, FAVORITO_ERROR } from '@/components/favorito-boton';
import { precioARS, SiteNav } from '@/components/site-nav';
import { TileProducto } from '@/components/tile-producto';
import { juegosTexto, ROTULO_ALIADA, ROTULO_PROPIA } from '@/app/editoriales/formato';
import { api, ApiError, type FavoritoResumen } from '@/lib/api';
import { agregarAlCarrito as agregarJuego, interpretarFallo } from '@/lib/carrito';

// Textos literales del CU-09.
const VACIO = 'Todavía no guardaste favoritos aquí';
const NO_DISPONIBLE = 'No disponible actualmente';
const SIN_STOCK = 'Sin stock temporalmente';

/** Paso 8: solo un juego disponible y con stock se suma al carrito. */
const puedeAgregarse = (f: FavoritoResumen): boolean => f.tipo === 'product' && f.disponible !== false && (f.stock ?? 0) > 0;

function Vacio({ tipo }: { tipo: 'juegos' | 'editoriales' }) {
  return (
    <EstadoVacio
      icono={<IconoFavorito size={40} />}
      titulo={VACIO}
      accion={
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', justifyContent: 'center' }}>
          <Boton variante={tipo === 'juegos' ? 'primario' : 'fantasma'} href="/catalogo">
            Explorar el catálogo
          </Boton>
          <Boton variante={tipo === 'editoriales' ? 'primario' : 'fantasma'} href="/editoriales">
            Explorar editoriales
          </Boton>
        </div>
      }
    />
  );
}

/** CU-09 (v2) · Mis Favoritos: pestañas Juegos y Editoriales, con precio, stock y disponibilidad en vivo (RN-09.5). */
export default function FavoritosPage() {
  const router = useRouter();
  const { notificar } = useToast();
  const [favoritos, setFavoritos] = useState<FavoritoResumen[]>([]);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [quitando, setQuitando] = useState<string | null>(null);
  const [agregando, setAgregando] = useState<string | null>(null);

  const cargar = useCallback(() => {
    setEstado('cargando');
    api
      .misFavoritos()
      .then((r) => {
        setFavoritos(r);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/cuenta/favoritos'); // A6: sesión vencida
        else setEstado('error');
      });
  }, [router]);

  useEffect(cargar, [cargar]);

  async function quitar(f: FavoritoResumen): Promise<void> {
    setQuitando(f.id);
    try {
      await api.quitarFavorito(f.id);
      setFavoritos((actual) => actual.filter((x) => x.id !== f.id));
      notificar(FAVORITO_ELIMINADO, 'ok');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/cuenta/favoritos');
      else notificar(FAVORITO_ERROR, 'error');
    } finally {
      setQuitando(null);
    }
  }

  /** CU-10 desde favoritos: suma una unidad; los avisos de stock (A2/A3) vienen del servidor. */
  async function agregarAlCarrito(f: FavoritoResumen): Promise<void> {
    setAgregando(f.id);
    try {
      await agregarJuego(f.item_id, 1);
      notificar('Agregado al carrito.', 'ok');
    } catch (err) {
      const fallo = interpretarFallo(err);
      notificar(fallo.mensaje, fallo.tipo === 'error' ? 'error' : 'info');
    } finally {
      setAgregando(null);
    }
  }

  const juegos = favoritos.filter((f) => f.tipo === 'product');
  const editoriales = favoritos.filter((f) => f.tipo === 'editorial_partner');

  const botonQuitar = (f: FavoritoResumen) => (
    <Boton variante="fantasma" cargando={quitando === f.id} onClick={() => quitar(f)} aria-label={`Quitar ${f.titulo} de favoritos`}>
      Quitar
    </Boton>
  );

  const pestanaJuegos =
    juegos.length === 0 ? (
      <Vacio tipo="juegos" />
    ) : (
      <ul className="fav-lista">
        {juegos.map((f) => (
          <li key={f.id} className="fav-item">
            {f.imagen_url ? (
              <img className="fav-item__img" src={f.imagen_url} alt="" loading="lazy" />
            ) : (
              <div className="thumb fav-item__img">
                <TileProducto semilla={f.item_id} />
              </div>
            )}
            <div className="fav-item__cuerpo">
              <h3 className="juego__nombre">{f.titulo}</h3>
              {f.editorial ? <p className="juego__meta">{f.editorial}</p> : null}
              {f.disponible === false ? (
                <p>
                  <Insignia variante="off">{NO_DISPONIBLE}</Insignia>
                </p>
              ) : (
                <>
                  <p className="juego__precio">{f.precio !== null && f.precio !== undefined ? precioARS(f.precio) : ''}</p>
                  <p>{(f.stock ?? 0) > 0 ? <Insignia variante="ok">Disponible</Insignia> : <Insignia variante="off">{SIN_STOCK}</Insignia>}</p>
                </>
              )}
            </div>
            <div className="fav-item__acciones">
              <Boton variante="fantasma" href={`/catalogo/juego?id=${f.item_id}`} aria-label={`Ver la ficha de ${f.titulo}`}>
                Ver ficha
              </Boton>
              <Boton disabled={!puedeAgregarse(f)} cargando={agregando === f.id} onClick={() => agregarAlCarrito(f)}>
                Agregar al carrito
              </Boton>
              {botonQuitar(f)}
            </div>
          </li>
        ))}
      </ul>
    );

  const pestanaEditoriales =
    editoriales.length === 0 ? (
      <Vacio tipo="editoriales" />
    ) : (
      <ul className="fav-lista">
        {editoriales.map((f) => (
          <li key={f.id} className="fav-item">
            {f.imagen_url ? (
              <img className="fav-item__img fav-item__img--logo" src={f.imagen_url} alt={`Logotipo de ${f.titulo}`} loading="lazy" />
            ) : (
              <div className="thumb fav-item__img">
                <TileProducto semilla={f.item_id} />
              </div>
            )}
            <div className="fav-item__cuerpo">
              <h3 className="juego__nombre">{f.titulo}</h3>
              <p>
                <Insignia variante={f.propia ? 'marca' : 'neutra'}>{f.propia ? ROTULO_PROPIA : ROTULO_ALIADA}</Insignia>
              </p>
              {f.disponible === false ? (
                <p>
                  <Insignia variante="off">{NO_DISPONIBLE}</Insignia>
                </p>
              ) : (
                <p className="juego__meta">{juegosTexto(f.juegos_activos ?? 0)}</p>
              )}
            </div>
            <div className="fav-item__acciones">
              <Boton
                variante="fantasma"
                href={f.slug ? `/editoriales/ver?slug=${encodeURIComponent(f.slug)}` : '/editoriales'}
                aria-label={`Ver la editorial ${f.titulo}`}
              >
                Ver editorial
              </Boton>
              {botonQuitar(f)}
            </div>
          </li>
        ))}
      </ul>
    );

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.2rem' }}>
        <Link href="/cuenta" style={{ fontSize: '0.9rem' }}>
          ← Mi cuenta
        </Link>
        <h1 style={{ fontSize: 'clamp(1.8rem, 5vw, 2.6rem)', margin: '0.6rem 0 1.2rem' }}>Mis favoritos</h1>

        {estado === 'cargando' ? <EstadoCarga>Cargando tus favoritos…</EstadoCarga> : null}
        {estado === 'error' ? (
          <EstadoError
            titulo="No pudimos cargar tus favoritos"
            accion={
              <Boton variante="primario" onClick={cargar}>
                Reintentar
              </Boton>
            }
          />
        ) : null}
        {estado === 'ok' ? (
          <Tabs
            etiqueta="Tipo de favoritos"
            pestanas={[
              { id: 'juegos', etiqueta: `Juegos (${juegos.length})`, contenido: pestanaJuegos },
              { id: 'editoriales', etiqueta: `Editoriales (${editoriales.length})`, contenido: pestanaEditoriales },
            ]}
          />
        ) : null}
      </main>
    </>
  );
}
