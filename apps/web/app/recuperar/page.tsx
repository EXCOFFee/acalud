'use client';

import { type FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { AuthShell } from '@/components/auth-shell';
import { Alerta, Campo } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { ES_MOVIL, INICIO_MOVIL } from '@/lib/plataforma';
import { haySesionProbable } from '@/lib/token-sesion';

const FORMATO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MENSAJE_FORMATO = 'Ingresá un correo electrónico válido, con el formato vos@escuela.edu.ar.';

/**
 * CU-04 (v2) · Recuperar contraseña, fase 1. Siempre muestra el mismo mensaje del servidor, exista o
 * no el correo (RN-04.1). Modern Web Guidance (forms / autofill): `type="email"`, `autocomplete="email"`,
 * `spellcheck="false"`, `required`, botón con el nombre de la acción.
 */
export default function RecuperarPage() {
  const [email, setEmail] = useState('');
  const [errorCampo, setErrorCampo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [conSesion, setConSesion] = useState(false);

  // A1: con una sesión vigente no se recupera nada; se manda a la cuenta o a cerrar sesión.
  useEffect(() => {
    if (!haySesionProbable()) return; // V109: sin pista de sesión no se pregunta (evita el 401)
    api
      .me()
      .then(() => setConSesion(true))
      .catch(() => undefined);
  }, []);

  async function enviar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    if (!FORMATO_EMAIL.test(email.trim())) {
      setErrorCampo(MENSAJE_FORMATO); // A6
      document.getElementById('email')?.focus();
      return;
    }
    setErrorCampo(null);
    setCargando(true);
    try {
      const r = await api.recuperar(email.trim());
      setAviso(r.mensaje);
    } catch (err) {
      setCargando(false);
      if (err instanceof ApiError && err.status === 422) {
        setErrorCampo(err.problema.errores?.[0]?.mensaje ?? MENSAJE_FORMATO);
        document.getElementById('email')?.focus();
      } else if (err instanceof ApiError && err.status === 429) {
        setError(err.problema.detail ?? 'Realizaste demasiadas solicitudes seguidas. Esperá unos minutos antes de volver a intentarlo.'); // A5
      } else {
        setError('No pudimos procesar tu solicitud en este momento. Intentá nuevamente.'); // A6
      }
    }
  }

  if (conSesion) {
    return (
      <AuthShell
        titulo="Ya iniciaste sesión"
        bajada="No hace falta recuperar la contraseña de esta cuenta."
        pie={ES_MOVIL ? <Link href={INICIO_MOVIL}>Ir al inicio</Link> : <Link href="/catalogo">Ir al catálogo</Link>}
      >
        <Alerta tipo="aviso">
          {ES_MOVIL ? (
            // V99: la cuenta (perfil y contraseña) se gestiona en la web.
            <>Para cambiar tu contraseña entrá a tu cuenta desde la web de Acalud.</>
          ) : (
            <>
              Para cambiar tu contraseña entrá a <Link href="/cuenta">tu cuenta</Link>.
            </>
          )}{' '}
          Si necesitás recuperar otra cuenta, primero cerrá la sesión actual desde el menú.
        </Alerta>
      </AuthShell>
    );
  }

  if (aviso !== null) {
    return (
      <AuthShell titulo="Revisá tu correo" bajada="Te enviamos las instrucciones si la cuenta existe." pie={<Link href="/login">Volver a ingresar</Link>}>
        <Alerta tipo="ok">{aviso}</Alerta>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      titulo="Recuperar contraseña"
      bajada="Te enviamos un enlace para volver a entrar."
      pie={
        <>
          ¿La recordaste? <Link href="/login">Ingresá</Link>
        </>
      }
    >
      <form onSubmit={(e) => void enviar(e)} noValidate>
        {error ? <Alerta tipo="error">{error}</Alerta> : null}
        <Campo
          id="email"
          name="email"
          etiqueta="Correo electrónico"
          type="email"
          autoComplete="email"
          spellCheck={false}
          enterKeyHint="send"
          required
          placeholder="vos@escuela.edu.ar"
          error={errorCampo ?? undefined}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setErrorCampo(null);
          }}
        />
        <button className="boton boton--primario boton--bloque" type="submit" disabled={cargando}>
          {cargando ? 'Enviando…' : 'Enviar instrucciones de recuperación'}
        </button>
      </form>
    </AuthShell>
  );
}
