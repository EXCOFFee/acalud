'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, type JuegoResumen } from '@/lib/api';
import { precioARS } from '@/components/site-nav';
import { TapaJuego } from '@/components/tapa-juego';

const CANTIDAD = 4;

/**
 * V131 · «Juegos destacados» de la portada: los mejor calificados del catálogo real (sin datos
 * inventados). El lugar de las 4 tarjetas está reservado desde el primer pintado, así la página no
 * salta cuando llegan (CLS). Si la API no responde, se dice y se ofrece el catálogo.
 */
export function JuegosDestacados() {
  const [juegos, setJuegos] = useState<JuegoResumen[] | null>(null);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    let vivo = true;
    api
      .listarJuegos({ orden: 'calificacion', con_stock: true })
      .then((r) => vivo && setJuegos(r.datos.slice(0, CANTIDAD)))
      .catch(() => vivo && setFallo(true));
    return () => {
      vivo = false;
    };
  }, []);

  if (fallo) {
    return (
      <div className="destacados__aviso">
        <p>No pudimos traer los juegos ahora.</p>
        <Link href="/catalogo">Ver el catálogo completo</Link>
      </div>
    );
  }

  return (
    <ul className="destacados__grid" aria-busy={juegos === null}>
      {juegos === null
        ? Array.from({ length: CANTIDAD }, (_, i) => (
            <li key={i} className="destacado destacado--cargando" aria-hidden="true">
              <div className="destacado__tapa" />
              <div className="destacado__cuerpo">
                <span className="destacado__linea" />
                <span className="destacado__linea destacado__linea--corta" />
              </div>
            </li>
          ))
        : juegos.map((j) => (
            <li key={j.id} className="destacado">
              {j.imagen_url ? (
                <img className="destacado__tapa" src={j.imagen_url} alt="" loading="lazy" />
              ) : (
                <div className="destacado__tapa thumb">
                  <TapaJuego semilla={j.id} materias={j.materias} />
                </div>
              )}
              <div className="destacado__cuerpo">
                <h3 className="destacado__nombre">
                  <Link className="card-link" href={`/catalogo/juego?id=${j.id}`}>
                    {j.nombre}
                  </Link>
                </h3>
                {j.editorial ? <p className="juego__meta">{j.editorial.nombre}</p> : null}
                <p className="destacado__precio">{precioARS(j.precio)}</p>
              </div>
            </li>
          ))}
    </ul>
  );
}
