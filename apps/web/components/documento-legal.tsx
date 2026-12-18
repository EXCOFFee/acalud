import type { ReactNode } from 'react';
import { SiteNav } from '@/components/site-nav';
import { VERSION_LEGAL, VIGENCIA_LEGAL } from '@/lib/legal';

export interface SeccionLegal {
  id: string;
  titulo: string;
  contenido: ReactNode;
}

/**
 * Marco de los textos legales: índice con anclas, versión y vigencia, y ancho de lectura acotado.
 * Es un componente de servidor: el texto es estático y viaja ya renderizado.
 */
export function DocumentoLegal({ titulo, resumen, secciones }: { titulo: string; resumen: string; secciones: SeccionLegal[] }) {
  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor legal">
        <p className="eyebrow">Documento legal</p>
        <h1 className="legal__titulo">{titulo}</h1>
        <p className="legal__meta">
          Versión {VERSION_LEGAL} · Vigente desde el {VIGENCIA_LEGAL}
        </p>
        <p className="legal__aviso" role="note">
          <strong>Proyecto académico.</strong> Acalud es el trabajo final de la Escuela Da Vinci. Este texto está redactado con criterio realista, pero no reemplaza el asesoramiento de un profesional del derecho.
        </p>
        <p>{resumen}</p>
        <nav aria-label={`Índice de ${titulo}`} className="legal__indice">
          <h2 className="legal__indice-titulo">Contenido</h2>
          <ol>
            {secciones.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>{s.titulo}</a>
              </li>
            ))}
          </ol>
        </nav>
        {secciones.map((s) => (
          <section key={s.id} id={s.id} className="legal__seccion" aria-labelledby={`${s.id}-t`}>
            <h2 id={`${s.id}-t`}>{s.titulo}</h2>
            {s.contenido}
          </section>
        ))}
      </main>
    </>
  );
}
