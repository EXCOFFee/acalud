'use client';

import { type FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { Alerta, Campo } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { destinoTrasIngreso, volverDeLaUrl } from '@/lib/destino';
import { ES_MOVIL } from '@/lib/plataforma';
import { type AvisoSalida, tomarAvisoSalida } from '@/lib/sesion-local';
import { haySesionProbable } from '@/lib/token-sesion';

type ErroresLogin = { email?: string | undefined; contrasena?: string | undefined };
type ErrorIngreso = { texto: string; recuperar?: boolean } | null;

/**
 * CU-02 (v2) · Iniciar sesión. Un único ingreso para comprador, docente, encargado y admin; el
 * servidor devuelve el contexto de la cuenta y la pantalla elige el destino (paso 10).
 * Modern Web Guidance (autofill-sign-in-form): `autocomplete="username"` y `current-password`,
 * ambos `required`, contraseña con botón para mostrarla y enlace a "¿Olvidaste tu contraseña?".
 */
export default function LoginPage() {
  const router = useRouter();
  const [datos, setDatos] = useState({ email: '', contrasena: '' });
  const [errores, setErrores] = useState<ErroresLogin>({});
  const [error, setError] = useState<ErrorIngreso>(null);
  const [cargando, setCargando] = useState(false);
  const [registro, setRegistro] = useState('/registro');
  // CU-03: tras cerrar sesión se llega acá con "Cerraste tu sesión de forma segura."
  const [aviso, setAviso] = useState<AvisoSalida | null>(null);

  useEffect(() => {
    const salida = tomarAvisoSalida();
    if (salida !== null) setAviso(salida);
    const volver = volverDeLaUrl();
    if (volver) setRegistro(`/registro?volver=${encodeURIComponent(volver)}`);
    // A1 · con una sesión vigente no se piden credenciales: se va al destino de su rol.
    if (!haySesionProbable()) return; // V109: sin pista de sesión no se pregunta (evita el 401)
    api
      .contexto()
      .then((c) => router.replace(destinoTrasIngreso(c, volver)))
      .catch(() => undefined);
  }, [router]);

  function validar(): ErroresLogin {
    const e: ErroresLogin = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email.trim())) e.email = 'Ingresá un correo electrónico válido, con el formato vos@escuela.edu.ar.';
    if (datos.contrasena === '') e.contrasena = 'Ingresá tu contraseña.';
    return e;
  }

  async function enviar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    // A7 · campos incompletos o correo con formato inválido: se marca el campo y no se envía.
    const hallados = validar();
    setErrores(hallados);
    if (hallados.email || hallados.contrasena) {
      document.getElementById(hallados.email ? 'email' : 'contrasena')?.focus();
      return;
    }
    setCargando(true);
    try {
      const r = await api.login(datos);
      router.replace(destinoTrasIngreso(r.contexto, volverDeLaUrl()));
    } catch (err) {
      // A2 · se borra la contraseña y se conserva el correo.
      setDatos((d) => ({ ...d, contrasena: '' }));
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setError({ texto: err.problema.detail ?? 'El correo electrónico o la contraseña son incorrectos.' });
      } else if (err instanceof ApiError && err.status === 423) {
        setError({ texto: err.problema.detail ?? 'Superaste el máximo de intentos fallidos.', recuperar: true });
      } else {
        setError({ texto: 'No pudimos iniciar tu sesión en este momento. Intentá nuevamente.' });
      }
      document.getElementById('contrasena')?.focus();
      setCargando(false);
    }
  }

  return (
    <AuthShell
      titulo="Ingresar"
      bajada={
        ES_MOVIL
          ? 'Acalud Ludoteca: para docentes y encargados de las ludotecas escolares.'
          : 'Un solo ingreso para la tienda y para las escuelas donde trabajás.'
      }
      pie={
        ES_MOVIL ? (
          // CU-02 A8 (V99): la APK no crea cuentas; la invitación de la escuela llega por correo.
          <>¿Todavía no tenés cuenta? Pedile a tu escuela que te invite.</>
        ) : (
          <>
            ¿No tenés cuenta? <Link href={registro}>Creá una</Link>
          </>
        )
      }
    >
      <form onSubmit={(e) => void enviar(e)} noValidate>
        {aviso !== null ? <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta> : null}
        {error ? (
          <Alerta tipo="error">
            {error.texto}
            {error.recuperar ? (
              <>
                {' '}
                <Link href="/recuperar">Restablecer mi contraseña</Link>
              </>
            ) : null}
          </Alerta>
        ) : null}
        <Campo
          id="email"
          name="email"
          etiqueta="Correo electrónico"
          type="email"
          autoComplete="username"
          spellCheck={false}
          enterKeyHint="next"
          required
          placeholder="vos@escuela.edu.ar"
          error={errores.email}
          value={datos.email}
          onChange={(e) => {
            setDatos((d) => ({ ...d, email: e.target.value }));
            setErrores((x) => ({ ...x, email: undefined }));
          }}
        />
        <Campo
          id="contrasena"
          name="contrasena"
          etiqueta="Contraseña"
          type="password"
          autoComplete="current-password"
          enterKeyHint="go"
          required
          error={errores.contrasena}
          value={datos.contrasena}
          onChange={(e) => {
            setDatos((d) => ({ ...d, contrasena: e.target.value }));
            setErrores((x) => ({ ...x, contrasena: undefined }));
          }}
        />
        <button className="boton boton--primario boton--bloque" type="submit" disabled={cargando}>
          {cargando ? 'Ingresando…' : 'Ingresar'}
        </button>
        <p style={{ textAlign: 'center', margin: '0.9rem 0 0' }}>
          <Link href="/recuperar">¿Olvidaste tu contraseña?</Link>
        </p>
      </form>
    </AuthShell>
  );
}
