'use client';

import { type FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { Alerta, Campo } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { requisitosContrasena } from '@/lib/registro';
import { guardarAvisoSalida } from '@/lib/sesion-local';

type Estado = 'verificando' | 'invalido' | 'error' | 'formulario';
type Errores = { contrasena_nueva?: string | undefined; confirmar_contrasena?: string | undefined };

const MENSAJE_VENCIDO = 'Este enlace de recuperación venció o ya fue utilizado. Solicitá uno nuevo para continuar.';

/**
 * CU-04 (v2) · Recuperar contraseña, fase 2. Al abrir el enlace se comprueba el token (paso 9) antes de
 * mostrar el formulario; si no sirve, A3. El token no se guarda: vive en la memoria de la pantalla.
 * El encabezado `Referrer-Policy: no-referrer` de esta ruta (`vercel.json`) evita que salga por el referer.
 */
export default function RestablecerPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [estado, setEstado] = useState<Estado>('verificando');
  const [nueva, setNueva] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [errores, setErrores] = useState<Errores>({});
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('token');
    setToken(t);
    if (!t) {
      setEstado('invalido');
      return;
    }
    api
      .validarEnlaceRecuperacion(t)
      .then(() => setEstado('formulario'))
      .catch((err: unknown) => setEstado(err instanceof ApiError && err.status === 410 ? 'invalido' : 'error'));
  }, []);

  function validar(): Errores {
    const e: Errores = {};
    if (!requisitosContrasena(nueva).every((r) => r.cumplido)) e.contrasena_nueva = 'La contraseña no cumple todos los requisitos de la lista.';
    if (confirmar !== nueva) e.confirmar_contrasena = 'Las contraseñas no coinciden.';
    return e;
  }

  async function enviar(ev: FormEvent<HTMLFormElement>): Promise<void> {
    ev.preventDefault();
    setError(null);
    const hallados = validar();
    setErrores(hallados);
    if (hallados.contrasena_nueva || hallados.confirmar_contrasena) {
      document.getElementById(hallados.contrasena_nueva ? 'contrasena_nueva' : 'confirmar_contrasena')?.focus();
      return;
    }
    if (token === null) return;
    setCargando(true);
    try {
      const r = await api.restablecer(token, nueva, confirmar);
      // Paso 16: el mensaje de éxito se muestra en el ingreso (el mismo aviso de una sola vez que usa el cierre de sesión).
      guardarAvisoSalida({ texto: r.mensaje, tipo: 'ok' });
      router.replace('/login');
    } catch (err) {
      setCargando(false);
      // A4: se vacían los dos campos y el enlace sigue vigente.
      setNueva('');
      setConfirmar('');
      if (err instanceof ApiError && err.status === 410) {
        setEstado('invalido');
      } else if (err instanceof ApiError && err.status === 422) {
        const porCampo: Errores = {};
        for (const x of err.problema.errores ?? []) {
          if (x.campo === 'contrasena_nueva' || x.campo === 'confirmar_contrasena') porCampo[x.campo] = x.mensaje;
        }
        setErrores(porCampo);
        if (Object.keys(porCampo).length === 0) setError(err.problema.detail ?? 'Revisá la contraseña nueva.');
        document.getElementById(porCampo.contrasena_nueva || !porCampo.confirmar_contrasena ? 'contrasena_nueva' : 'confirmar_contrasena')?.focus();
      } else {
        setError('No pudimos procesar tu solicitud en este momento. Intentá nuevamente.'); // A6
      }
    }
  }

  if (estado === 'verificando') {
    return (
      <AuthShell titulo="Verificando el enlace" bajada="Un momento…" pie={null}>
        <p role="status">Estamos comprobando tu enlace de recuperación.</p>
      </AuthShell>
    );
  }

  if (estado === 'invalido') {
    return (
      <AuthShell titulo="Enlace no válido" bajada="No pudimos usar este enlace." pie={<Link href="/login">Volver a ingresar</Link>}>
        <Alerta tipo="error">{MENSAJE_VENCIDO}</Alerta>
        <Link className="boton boton--primario boton--bloque" href="/recuperar">
          Solicitar un nuevo enlace
        </Link>
      </AuthShell>
    );
  }

  if (estado === 'error') {
    return (
      <AuthShell titulo="No pudimos verificar el enlace" bajada="Puede ser un problema de conexión." pie={<Link href="/login">Volver a ingresar</Link>}>
        <Alerta tipo="error">No pudimos procesar tu solicitud en este momento. Intentá nuevamente.</Alerta>
        <button className="boton boton--primario boton--bloque" type="button" onClick={() => window.location.reload()}>
          Reintentar
        </button>
      </AuthShell>
    );
  }

  const reglas = requisitosContrasena(nueva);
  return (
    <AuthShell
      titulo="Elegí una contraseña nueva"
      bajada="Con esto recuperás el acceso a tu cuenta."
      pie={
        <>
          ¿El enlace venció? <Link href="/recuperar">Pedí otro</Link>
        </>
      }
    >
      <form onSubmit={(e) => void enviar(e)} noValidate>
        {error ? <Alerta tipo="error">{error}</Alerta> : null}
        {/* Los requisitos van arriba del campo (el teclado del celular no los tapa) y dicen su estado con texto. */}
        <ul id="contrasena-reglas" className="reglas-contrasena" aria-label="Requisitos de la contraseña">
          {reglas.map((r) => (
            <li key={r.id} className={r.cumplido ? 'reglas-contrasena__ok' : undefined}>
              <span aria-hidden="true">{r.cumplido ? '✓' : '○'}</span> {r.texto}
              <span className="visually-hidden">{r.cumplido ? ' (cumplido)' : ' (pendiente)'}</span>
            </li>
          ))}
        </ul>
        <Campo
          id="contrasena_nueva"
          name="contrasena_nueva"
          etiqueta="Nueva contraseña"
          type="password"
          autoComplete="new-password"
          enterKeyHint="next"
          required
          aria-describedby="contrasena-reglas"
          error={errores.contrasena_nueva}
          value={nueva}
          onChange={(e) => {
            setNueva(e.target.value);
            setErrores((x) => ({ ...x, contrasena_nueva: undefined }));
          }}
        />
        <Campo
          id="confirmar_contrasena"
          name="confirmar_contrasena"
          etiqueta="Confirmar nueva contraseña"
          type="password"
          autoComplete="new-password"
          enterKeyHint="go"
          required
          error={errores.confirmar_contrasena}
          value={confirmar}
          onChange={(e) => {
            setConfirmar(e.target.value);
            setErrores((x) => ({ ...x, confirmar_contrasena: undefined }));
          }}
        />
        <button className="boton boton--primario boton--bloque" type="submit" disabled={cargando}>
          {cargando ? 'Guardando…' : 'Guardar nueva contraseña'}
        </button>
      </form>
    </AuthShell>
  );
}
