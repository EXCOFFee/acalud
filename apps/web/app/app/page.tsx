'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { IrA } from '@/components/guarda-movil';
import { SiteNav } from '@/components/site-nav';
import { EstadoCarga, EstadoError } from '@/components/ui';
import { api, ApiError, type ContextoCuenta } from '@/lib/api';
import { ES_MOVIL } from '@/lib/plataforma';

/**
 * RFM-01 (V99) · Inicio de la APK: las escuelas donde trabaja la persona y los accesos del Módulo B.
 * Versión base de la unidad 5 del plan; la unidad 7 le suma el selector, «Escanear caja» y el
 * resumen operativo del Encargado. En la web no existe: lleva a la portada.
 */
export default function InicioMovil() {
  if (!ES_MOVIL) return <IrA destino="/" />;
  return <Inicio />;
}

function Inicio() {
  const router = useRouter();
  const [contexto, setContexto] = useState<ContextoCuenta | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    api
      .contexto()
      .then(setContexto)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login');
        else setError(true);
      });
  }, [router]);

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '1.6rem', maxWidth: '40rem' }}>
        <h1>Inicio</h1>
        {error ? <EstadoError titulo="No pudimos cargar tus escuelas">Revisá la conexión e intentá de nuevo.</EstadoError> : null}
        {contexto === null && !error ? <EstadoCarga>Cargando tus escuelas…</EstadoCarga> : null}
        {contexto !== null ? (
          <>
            <ul className="inicio-movil__escuelas">
              {contexto.escuelas.map((e) => (
                <li key={e.id}>
                  <Link className="boton boton--primario boton--bloque" href={`/institucion/ludoteca?institucion=${e.id}`}>
                    Ludoteca de {e.nombre}
                    <span className="inicio-movil__rol">{e.rol === 'encargado' ? 'Encargado/a' : 'Docente'}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <ul className="inicio-movil__accesos">
              <li>
                <Link className="boton boton--fantasma boton--bloque" href="/mis-sesiones">
                  Mis sesiones
                </Link>
              </li>
              <li>
                <Link className="boton boton--fantasma boton--bloque" href="/invitaciones">
                  Invitaciones{contexto.invitaciones_pendientes > 0 ? ` (${contexto.invitaciones_pendientes})` : ''}
                </Link>
              </li>
            </ul>
          </>
        ) : null}
      </main>
    </>
  );
}
