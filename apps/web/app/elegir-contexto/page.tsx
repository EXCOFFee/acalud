'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { SiteNav } from '@/components/site-nav';
import { Alerta, EstadoCarga, EstadoError, IconoCarrito, IconoEscuela } from '@/components/ui';
import { api, ApiError, type ContextoCuenta } from '@/lib/api';

const ROL: Record<'encargado' | 'docente', string> = { encargado: 'Encargado/a', docente: 'Docente' };

/**
 * CU-02 paso 10 (V73) · Selector de contexto. Quien trabaja en una o más escuelas elige entre la
 * Ludoteca de cada escuela (Módulo B, sin precios ni carrito: RN-01) y la Tienda Acalud (Módulo A).
 * Se puede cambiar de contexto sin cerrar sesión (RN-02.2). Las invitaciones pendientes se avisan
 * con un enlace a la bandeja de CU-21.
 */
export default function ElegirContextoPage() {
  const router = useRouter();
  const [contexto, setContexto] = useState<ContextoCuenta | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    api
      .contexto()
      .then((c) => {
        if (c.es_admin) router.replace('/admin'); // RN-02.4: el admin solo entra al Backoffice
        else setContexto(c);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=%2Felegir-contexto');
        else setError(true);
      });
  }, [router]);

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.2rem', maxWidth: '52rem' }}>
        <p className="eyebrow">Tu cuenta</p>
        <h1 style={{ fontSize: 'clamp(1.8rem, 5vw, 2.4rem)', margin: '0.3rem 0 1.4rem' }}>¿Dónde querés entrar?</h1>

        {error ? <EstadoError titulo="No pudimos cargar tus espacios">Probá recargar la página.</EstadoError> : null}
        {!error && contexto === null ? <EstadoCarga>Cargando tus espacios…</EstadoCarga> : null}

        {contexto ? (
          <>
            {contexto.invitaciones_pendientes > 0 ? (
              <Alerta tipo="aviso">
                {contexto.invitaciones_pendientes === 1
                  ? 'Tenés una invitación pendiente para sumarte a una escuela.'
                  : `Tenés ${contexto.invitaciones_pendientes} invitaciones pendientes para sumarte a escuelas.`}{' '}
                <Link href="/invitaciones">Ver invitaciones</Link>
              </Alerta>
            ) : null}

            <ul className="contextos" role="list">
              {contexto.escuelas.map((e) => (
                <li key={e.id}>
                  <Link className="contexto" href={`/institucion/ludoteca?institucion=${encodeURIComponent(e.id)}`}>
                    <IconoEscuela size={28} aria-hidden="true" />
                    <span className="contexto__texto">
                      <span className="contexto__titulo">Ludoteca · {e.nombre}</span>
                      <span className="contexto__detalle">{ROL[e.rol]}</span>
                    </span>
                  </Link>
                </li>
              ))}
              <li>
                <Link className="contexto" href="/catalogo">
                  <IconoCarrito size={28} aria-hidden="true" />
                  <span className="contexto__texto">
                    <span className="contexto__titulo">Tienda Acalud</span>
                    <span className="contexto__detalle">Comprá juegos para vos o tu aula</span>
                  </span>
                </Link>
              </li>
            </ul>
          </>
        ) : null}
      </main>
    </>
  );
}
