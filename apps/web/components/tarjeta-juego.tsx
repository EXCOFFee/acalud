import Link from 'next/link';
import { BotonFavorito } from '@/components/favorito-boton';
import { precioARS } from '@/components/site-nav';
import { TapaJuego } from '@/components/tapa-juego';
import { promedioTexto, rango, resenasTexto, SIN_STOCK } from '@/app/catalogo/formato';
import type { JuegoResumen } from '@/lib/api';

/** Calificación: estrella decorativa + texto; nunca solo el ícono. */
export function Estrellas({ promedio, cantidad }: { promedio: number | null; cantidad: number }) {
  if (promedio === null) return <span className="juego__meta">Sin reseñas todavía</span>;
  return (
    <span className="estrellas">
      <span aria-hidden="true">★</span> {promedioTexto(promedio)}
      <span className="visually-hidden"> de 5</span>
      <span className="juego__meta"> ({resenasTexto(cantidad)})</span>
    </span>
  );
}

/**
 * CU-07 · tarjeta de la grilla (paso 3). Patrón de tarjeta con enlace estirado (Modern Web Guidance):
 * el título es el único enlace a la ficha y cubre la tarjeta; el favorito queda como control propio.
 */
export function TarjetaJuego({
  juego,
  favoritoId,
  onFavorito,
  nivelTitulo = 'h2',
}: {
  juego: JuegoResumen;
  favoritoId: string | null;
  onFavorito: (favoritoId: string | null) => void;
  nivelTitulo?: 'h2' | 'h3';
}) {
  const Titulo = nivelTitulo;
  const ludico = [
    rango(juego.edad_min, juego.edad_max, 'años'),
    rango(juego.jugadores_min, juego.jugadores_max, 'jugadores'),
    juego.duracion_minutos !== null ? `${juego.duracion_minutos} min` : null,
  ].filter((x): x is string => x !== null);
  const etiquetas = [...juego.niveles, ...juego.habilidades].slice(0, 4);

  return (
    <article className="tarjeta-juego">
      {juego.imagen_url ? (
        <img className="tarjeta-juego__img" src={juego.imagen_url} alt="" loading="lazy" />
      ) : (
        <div className="thumb tarjeta-juego__img">
          <TapaJuego semilla={juego.id} materias={juego.materias} />
        </div>
      )}
      <header className="tarjeta-juego__cabecera">
        {juego.editorial ? <p className="juego__meta">{juego.editorial.nombre}</p> : null}
        <Titulo className="juego__nombre">
          <Link className="card-link" href={`/catalogo/juego?id=${juego.id}`}>
            {juego.nombre}
          </Link>
        </Titulo>
      </header>
      <div className="tarjeta-juego__cuerpo">
        {etiquetas.length > 0 ? (
          <ul className="etiquetas" aria-label="Niveles y habilidades">
            {etiquetas.map((e) => (
              <li key={e} className="chip chip--neutra">
                {e}
              </li>
            ))}
          </ul>
        ) : null}
        {ludico.length > 0 ? <p className="juego__meta">{ludico.join(' · ')}</p> : null}
        <Estrellas promedio={juego.calificacion.promedio} cantidad={juego.calificacion.cantidad} />
      </div>
      <footer className="tarjeta-juego__pie">
        <div>
          <p className="juego__precio">{precioARS(juego.precio)}</p>
          <p className="tarjeta-juego__estado">
            {juego.con_stock ? <span className="chip chip--ok">Disponible</span> : <span className="chip chip--off">{SIN_STOCK}</span>}
            {juego.descuento_volumen ? (
              <span className="chip chip--marca">
                −{juego.descuento_volumen.descuento_pct}% desde {juego.descuento_volumen.cantidad_minima} u.
              </span>
            ) : null}
          </p>
        </div>
        <BotonFavorito tipo="producto" itemId={juego.id} favoritoId={favoritoId} onCambio={onFavorito} />
      </footer>
    </article>
  );
}
