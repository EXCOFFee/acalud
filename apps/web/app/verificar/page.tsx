'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { Alerta } from '@/components/ui';
import { api } from '@/lib/api';

export default function VerificarPage() {
  const router = useRouter();
  const [estado, setEstado] = useState<'verificando' | 'ok' | 'error'>('verificando');
  const [conSesion, setConSesion] = useState(false);
  const [reenvio, setReenvio] = useState<string | null>(null);
  const [reenviando, setReenviando] = useState(false);
  const corrido = useRef(false);

  // A5: con el enlace vencido o ya usado, quien tenga sesión puede pedir un correo nuevo.
  useEffect(() => {
    if (estado !== 'error') return;
    api
      .me()
      .then(() => setConSesion(true))
      .catch(() => setConSesion(false));
  }, [estado]);

  async function reenviar(): Promise<void> {
    setReenviando(true);
    setReenvio(null);
    try {
      const r = await api.reenviarVerificacion();
      setReenvio(r.mensaje);
    } catch {
      setReenvio('No pudimos reenviar el correo ahora. Probá de nuevo en unos minutos.');
    } finally {
      setReenviando(false);
    }
  }

  useEffect(() => {
    if (corrido.current) return; // el token es de un solo uso: evita la doble ejecución
    corrido.current = true;

    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) {
      setEstado('error');
      return;
    }
    api
      .verificar(token)
      .then(() => {
        setEstado('ok');
        setTimeout(() => router.replace('/cuenta'), 1500);
      })
      .catch(() => setEstado('error'));
  }, [router]);

  return (
    <AuthShell
      titulo={estado === 'ok' ? '¡Cuenta verificada!' : 'Verificando tu cuenta'}
      bajada={estado === 'ok' ? 'Te llevamos a tu cuenta…' : 'Un momento.'}
      pie={<Link href="/login">Ir a ingresar</Link>}
    >
      {estado === 'verificando' ? (
        <p style={{ color: 'var(--tinta-suave)' }}>Validando el enlace…</p>
      ) : null}
      {estado === 'ok' ? (
        <Alerta tipo="ok">Tu cuenta quedó activada. Ya podés comprar juegos y acceder a todo.</Alerta>
      ) : null}
      {estado === 'error' ? (
        <>
          <Alerta tipo="error">El enlace es inválido, venció o ya fue utilizado.</Alerta>
          {conSesion ? (
            <>
              <button type="button" className="boton boton--primario boton--bloque" onClick={() => void reenviar()} disabled={reenviando}>
                {reenviando ? 'Reenviando…' : 'Reenviar correo de verificación'}
              </button>
              <p role="status" style={{ margin: '0.6rem 0 0', minHeight: '1.4em' }}>
                {reenvio}
              </p>
            </>
          ) : (
            <p style={{ margin: 0 }}>
              Para pedir un correo nuevo, <Link href="/login?volver=%2Fverificar">ingresá a tu cuenta</Link>.
            </p>
          )}
        </>
      ) : null}
    </AuthShell>
  );
}
