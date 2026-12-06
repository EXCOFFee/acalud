'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { Alerta } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { guardarAvisoSalida, limpiarMemoriaDePestana } from '@/lib/sesion-local';

type Resultado =
  | { tipo: 'confirmando' }
  | { tipo: 'ok'; mensaje: string }
  | { tipo: 'error'; texto: string; reintentar: boolean };

const SIN_CONEXION = 'No pudimos confirmar el cambio por un problema de conexión. Volvé a abrir el enlace en unos minutos.';

/**
 * CU-06 (v2) pasos 10 a 12 · Confirma el enlace enviado al correo nuevo. El servidor cierra todas las
 * sesiones, así que al terminar se lleva a ingresar con el correo nuevo (no a /cuenta). A4: otra
 * cuenta tomó el correo (409). A5: enlace vencido o ya usado (410).
 */
export default function ConfirmarCorreoPage() {
  const router = useRouter();
  const [res, setRes] = useState<Resultado>({ tipo: 'confirmando' });
  const corrido = useRef(false);

  useEffect(() => {
    if (corrido.current) return; // el enlace es de un solo uso: evita la doble ejecución
    corrido.current = true;

    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) {
      setRes({ tipo: 'error', texto: 'El enlace de confirmación no es válido. Ingresá a Mi Cuenta para solicitar nuevamente el cambio de correo.', reintentar: false });
      return;
    }
    api
      .confirmarCambioCorreo(token)
      .then((r) => {
        limpiarMemoriaDePestana();
        guardarAvisoSalida({ texto: r.mensaje, tipo: 'ok' });
        setRes({ tipo: 'ok', mensaje: r.mensaje });
        setTimeout(() => router.replace('/login'), 3000);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && (err.status === 409 || err.status === 410)) {
          setRes({ tipo: 'error', texto: err.problema.detail ?? 'El enlace de confirmación no es válido.', reintentar: false });
        } else {
          setRes({ tipo: 'error', texto: SIN_CONEXION, reintentar: true });
        }
      });
  }, [router]);

  return (
    <AuthShell
      titulo={res.tipo === 'ok' ? '¡Correo actualizado!' : 'Confirmando tu nuevo correo'}
      bajada={res.tipo === 'ok' ? 'Te llevamos a ingresar con tu correo nuevo…' : 'Un momento.'}
      pie={<Link href="/cuenta/correo">Ir a cambiar el correo</Link>}
    >
      {res.tipo === 'confirmando' ? <p style={{ color: 'var(--tinta-suave)' }}>Validando el enlace…</p> : null}
      {res.tipo === 'ok' ? (
        <>
          <Alerta tipo="ok">{res.mensaje}</Alerta>
          <p>
            <Link className="boton boton--primario" href="/login">
              Ingresar
            </Link>
          </p>
        </>
      ) : null}
      {res.tipo === 'error' ? (
        <Alerta tipo="error">
          {res.texto} {res.reintentar ? null : <Link href="/cuenta/correo">Solicitar el cambio otra vez</Link>}
        </Alerta>
      ) : null}
    </AuthShell>
  );
}
