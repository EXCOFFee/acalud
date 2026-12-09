'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RUTA_ESCANER } from '@/components/barra-inferior';
import { IrA } from '@/components/guarda-movil';
import { SiteNav } from '@/components/site-nav';
import { EstadoCarga, EstadoError, IconoEscanear, Selector } from '@/components/ui';
import { api, ApiError, type ContextoCuenta } from '@/lib/api';
import { conEscuela, elegirEscuela, escuelaRecordada, recordarEscuela } from '@/lib/escuela-activa';
import { ES_MOVIL } from '@/lib/plataforma';
import { ResumenEncargado } from './resumen-encargado';

/**
 * RFM-01 (V101) · Inicio de la APK: la escuela activa, «Escanear caja» y los accesos del Módulo B;
 * para el Encargado, además, el resumen operativo de la ludoteca (RFM-10). En la web no existe:
 * lleva a la portada.
 */
export default function InicioMovil() {
  if (!ES_MOVIL) return <IrA destino="/" />;
  return <Inicio />;
}

function Inicio() {
  const router = useRouter();
  const [contexto, setContexto] = useState<ContextoCuenta | null>(null);
  const [escuela, setEscuela] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    api
      .contexto()
      .then((c) => {
        setContexto(c);
        const pedida = new URLSearchParams(window.location.search).get('institucion');
        const elegida = elegirEscuela(
          c.escuelas.map((e) => e.id),
          pedida,
          escuelaRecordada(),
        );
        setEscuela(elegida);
        if (elegida) recordarEscuela(elegida);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login');
        else setError(true);
      });
  }, [router]);

  const cambiarEscuela = (id: string): void => {
    setEscuela(id);
    recordarEscuela(id);
  };

  const activa = contexto?.escuelas.find((e) => e.id === escuela) ?? null;
  const invitaciones = contexto?.invitaciones_pendientes ?? 0;

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor inicio-movil">
        <h1>Inicio</h1>
        {error ? <EstadoError titulo="No pudimos cargar tus escuelas">Revisá la conexión e intentá de nuevo.</EstadoError> : null}
        {contexto === null && !error ? <EstadoCarga>Cargando tus escuelas…</EstadoCarga> : null}

        {contexto !== null && activa === null ? (
          // CU-02 A8: a la APK solo entra quien tiene una escuela o una invitación pendiente.
          <section className="inicio-movil__bloque" aria-labelledby="t-sin-escuela">
            <h2 id="t-sin-escuela">Todavía no trabajás en ninguna ludoteca</h2>
            <p>Aceptá la invitación de tu escuela para empezar a usar la ludoteca.</p>
            <Link className="boton boton--primario boton--bloque inicio-movil__principal" href="/invitaciones">
              Ver invitaciones{invitaciones > 0 ? ` (${invitaciones})` : ''}
            </Link>
          </section>
        ) : null}

        {contexto !== null && activa !== null ? (
          <>
            {contexto.escuelas.length > 1 ? (
              <Selector id="escuela-activa" etiqueta="Escuela" value={activa.id} onChange={(e) => cambiarEscuela(e.target.value)}>
                {contexto.escuelas.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nombre}
                  </option>
                ))}
              </Selector>
            ) : (
              <p className="inicio-movil__escuela">{activa.nombre}</p>
            )}
            <p className="inicio-movil__rol">Tu rol: {activa.rol === 'encargado' ? 'Encargado/a de la ludoteca' : 'Docente'}</p>

            <Link className="boton boton--primario boton--bloque inicio-movil__principal" href={conEscuela(RUTA_ESCANER, activa.id)}>
              <IconoEscanear size={28} />
              Escanear caja
            </Link>

            <nav aria-label="Accesos de la ludoteca">
              <ul className="inicio-movil__accesos">
                <li>
                  <Link className="boton boton--fantasma boton--bloque" href={conEscuela('/institucion/ludoteca', activa.id)}>
                    Catálogo de juegos
                  </Link>
                </li>
                <li>
                  <Link className="boton boton--fantasma boton--bloque" href={conEscuela('/mis-sesiones', activa.id)}>
                    Mis sesiones
                  </Link>
                </li>
                {activa.rol === 'encargado' ? (
                  <>
                    <li>
                      <Link className="boton boton--fantasma boton--bloque" href={conEscuela('/institucion/ludoteca/prestamos', activa.id)}>
                        Préstamos y devoluciones
                      </Link>
                    </li>
                    <li>
                      <Link className="boton boton--fantasma boton--bloque" href={conEscuela('/institucion/ludoteca/servicios', activa.id)}>
                        Servicio técnico
                      </Link>
                    </li>
                  </>
                ) : null}
                <li>
                  <Link className="boton boton--fantasma boton--bloque" href="/invitaciones">
                    Invitaciones{invitaciones > 0 ? ` (${invitaciones})` : ''}
                  </Link>
                </li>
              </ul>
            </nav>

            {activa.rol === 'encargado' ? <ResumenEncargado key={activa.id} institucionId={activa.id} /> : null}
          </>
        ) : null}
      </main>
    </>
  );
}
