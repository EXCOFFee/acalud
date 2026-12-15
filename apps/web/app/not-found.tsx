import Link from 'next/link';
import { SiteNav } from '@/components/site-nav';
import { TapaJuego } from '@/components/tapa-juego';
import { ES_MOVIL, INICIO_MOVIL } from '@/lib/plataforma';

export const metadata = { title: 'Página no encontrada — Acalud' };

/**
 * V132 · 404 en español. Con el export estático, Next la genera como `404.html` y Vercel la sirve para
 * cualquier dirección que no existe (antes se veía la pantalla en inglés de Next). En la APK no hay
 * tienda (ADR-006), así que ahí se ofrece volver al inicio del Módulo B.
 */
export default function NoEncontrada() {
  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor no-encontrada">
        <div className="no-encontrada__dado thumb" aria-hidden="true">
          <TapaJuego semilla="404" />
        </div>
        <h1>No encontramos esa página</h1>
        <p>Puede que la dirección esté mal escrita o que la página ya no exista. Probá desde alguno de estos lugares.</p>
        <div className="no-encontrada__acciones">
          {ES_MOVIL ? (
            <Link className="boton boton--primario" href={INICIO_MOVIL}>
              Volver al inicio
            </Link>
          ) : (
            <>
              <Link className="boton boton--primario" href="/catalogo">
                Ver catálogo
              </Link>
              <Link className="boton boton--fantasma" href="/">
                Ir a la portada
              </Link>
            </>
          )}
        </div>
      </main>
    </>
  );
}
