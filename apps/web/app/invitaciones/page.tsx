'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, EstadoCarga, EstadoError, EstadoVacio, IconoEscuela, useToast } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type InvitacionRecibida } from '@/lib/api';

/**
 * CU-21 (v2) A3 · El docente ve sus invitaciones pendientes y las acepta o rechaza. Aceptar una
 * escuela no afecta las otras donde ya participa (RN-21.1).
 */
export default function InvitacionesPage() {
  const router = useRouter();
  const { notificar } = useToast();
  const [invitaciones, setInvitaciones] = useState<InvitacionRecibida[]>([]);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [ocupado, setOcupado] = useState<string | null>(null);

  useEffect(() => {
    api
      .misInvitaciones()
      .then((r) => {
        setInvitaciones(r.invitaciones);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/invitaciones');
        else setEstado('error');
      });
  }, [router]);

  async function responder(inv: InvitacionRecibida, aceptar: boolean): Promise<void> {
    setOcupado(inv.miembro_id);
    try {
      if (aceptar) {
        await api.aceptarInvitacion(inv.miembro_id);
        notificar(`¡Listo! Ya formás parte de la ludoteca de ${inv.institucion_nombre}.`, 'ok');
      } else {
        await api.rechazarInvitacion(inv.miembro_id);
        notificar(`Rechazaste la invitación de ${inv.institucion_nombre}.`, 'ok');
      }
      setInvitaciones((lista) => lista.filter((i) => i.miembro_id !== inv.miembro_id));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/invitaciones');
      else notificar(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos responder la invitación.') : 'No pudimos conectar.', 'error');
    } finally {
      setOcupado(null);
    }
  }

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.2rem', maxWidth: '720px' }}>
        <p className="eyebrow">Ludotecas institucionales</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Invitaciones</h1>

        {estado === 'cargando' ? <EstadoCarga>Cargando invitaciones…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar tus invitaciones" /> : null}

        {estado === 'ok' && invitaciones.length === 0 ? (
          <EstadoVacio icono={<IconoEscuela size={40} />} titulo="No tenés invitaciones pendientes">
            Si una escuela te invitó a su ludoteca y no la ves acá, revisá que hayas verificado tu correo.
          </EstadoVacio>
        ) : null}

        {estado === 'ok' && invitaciones.length > 0 ? (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.9rem' }}>
            {invitaciones.map((inv) => (
              <li key={inv.miembro_id} className="tarjeta">
                <h2 style={{ fontSize: '1.15rem', margin: '0 0 0.3rem' }}>{inv.institucion_nombre}</h2>
                <p style={{ margin: '0 0 0.9rem', color: 'var(--tinta-suave)' }}>
                  Te invitó a sumarte a su ludoteca como <strong>{inv.rol === 'encargado' ? 'Encargado' : 'Docente'}</strong>.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
                  <Boton variante="primario" cargando={ocupado === inv.miembro_id} onClick={() => void responder(inv, true)}>
                    Aceptar
                  </Boton>
                  <Boton variante="fantasma" disabled={ocupado === inv.miembro_id} onClick={() => void responder(inv, false)}>
                    Rechazar
                  </Boton>
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        {estado === 'ok' ? (
          <div style={{ marginTop: '1.4rem' }}>
            <Alerta tipo="aviso">Aceptar una invitación no cambia las otras escuelas en las que ya participás.</Alerta>
          </div>
        ) : null}
      </main>
    </>
  );
}
