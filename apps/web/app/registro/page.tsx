'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthShell } from '@/components/auth-shell';
import { Alerta, Campo } from '@/components/ui';
import { type AjusteCarrito, api, ApiError } from '@/lib/api';
import {
  CAMPOS_REGISTRO,
  type CampoRegistro,
  type DatosRegistro,
  type ErroresRegistro,
  requisitosContrasena,
  validarRegistro,
} from '@/lib/registro';
import { haySesionProbable } from '@/lib/token-sesion';

const VACIO: DatosRegistro = { nombre_completo: '', email: '', contrasena: '', confirmar_contrasena: '', acepta_terminos: false };

/** CU-01 A4 · Qué pasó con cada juego del carrito del navegador que no se pudo sumar tal cual. */
function textoAjuste(a: AjusteCarrito): string {
  const nombre = a.nombre ?? 'Un juego';
  return a.motivo === 'no_disponible'
    ? `${nombre}: ya no está disponible, así que no lo sumamos a tu carrito.`
    : `${nombre}: sumamos ${a.aplicado} de ${a.solicitado} unidades, que es lo que hay en stock.`;
}

export default function RegistroPage() {
  const router = useRouter();
  const [datos, setDatos] = useState<DatosRegistro>(VACIO);
  // V90 · trampa anti-bot: `sitio_web` está fuera de pantalla y una persona nunca lo completa; el tiempo en pantalla lo mide el servidor contra un mínimo.
  const [trampa, setTrampa] = useState('');
  const abiertoEn = useRef(0);
  // Modern Web Guidance (validate-input-after-interaction): el error de un campo aparece recién
  // cuando la persona lo terminó de completar (blur) o intentó enviar.
  const [tocados, setTocados] = useState<Partial<Record<CampoRegistro, boolean>>>({});
  const [intentoEnviar, setIntentoEnviar] = useState(false);
  const [errorServidor, setErrorServidor] = useState<ErroresRegistro>({});
  const [error, setError] = useState<string | null>(null);
  const [correoRepetido, setCorreoRepetido] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [hecho, setHecho] = useState<{ mensaje: string; ajustes: AjusteCarrito[] } | null>(null);
  const [reenvio, setReenvio] = useState<string | null>(null);
  const [reenviando, setReenviando] = useState(false);
  // Ruta a la que seguir tras el alta (ej. el checkout) y a la que apuntan los enlaces de ingreso.
  const [volver, setVolver] = useState<string | null>(null);
  const login = volver ? `/login?volver=${encodeURIComponent(volver)}` : '/login';

  useEffect(() => {
    abiertoEn.current = performance.now();
    const v = new URLSearchParams(window.location.search).get('volver');
    const destino = v && v.startsWith('/') && !v.startsWith('//') ? v : null;
    setVolver(destino);
    // A1 · con una sesión vigente no hay nada que registrar: se va al catálogo (o a donde venía).
    if (!haySesionProbable()) return; // V109: sin pista de sesión no se pregunta (evita el 401)
    api
      .me()
      .then(() => router.replace(destino ?? '/catalogo'))
      .catch(() => undefined);
  }, [router]);

  const errores: ErroresRegistro = { ...validarRegistro(datos) };
  const visible = (c: CampoRegistro): string | undefined => {
    if (errorServidor[c] !== undefined) return errorServidor[c];
    return tocados[c] || intentoEnviar ? errores[c] : undefined;
  };

  function cambiar<K extends keyof DatosRegistro>(campo: K, valor: DatosRegistro[K]): void {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrorServidor((e) => ({ ...e, [campo]: undefined }));
    setCorreoRepetido(null);
  }
  const alSalir = (campo: CampoRegistro) => (): void => setTocados((t) => ({ ...t, [campo]: true }));

  async function enviar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    setCorreoRepetido(null);
    setIntentoEnviar(true);
    const hallados = validarRegistro(datos);
    const primero = CAMPOS_REGISTRO.find((c) => hallados[c] !== undefined);
    if (primero !== undefined) {
      document.getElementById(primero === 'acepta_terminos' ? 'terminos' : primero)?.focus();
      return;
    }
    setCargando(true);
    try {
      const r = await api.registro({ ...datos, sitio_web: trampa, ms_formulario: Math.round(performance.now() - abiertoEn.current) });
      setHecho(r);
    } catch (err) {
      setCargando(false);
      // A3: se borran solo los campos de contraseña; nombre y correo se conservan.
      const limpiarContrasenas = (): void => setDatos((d) => ({ ...d, contrasena: '', confirmar_contrasena: '' }));
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setCorreoRepetido(err.problema.detail ?? 'Ya existe una cuenta registrada con ese correo electrónico.');
          document.getElementById('email')?.focus();
        } else if (err.status === 422) {
          const porCampo: ErroresRegistro = {};
          for (const x of err.problema.errores ?? []) {
            if (typeof x.campo === 'string' && (CAMPOS_REGISTRO as string[]).includes(x.campo)) porCampo[x.campo as CampoRegistro] = x.mensaje;
          }
          setErrorServidor(porCampo);
          limpiarContrasenas();
          if (Object.keys(porCampo).length === 0) setError(err.problema.detail ?? 'Revisá los datos del formulario.');
        } else if (err.status === 429) {
          setError('Hiciste demasiados intentos seguidos. Probá de nuevo en un rato.');
        } else {
          setError('No pudimos completar tu registro en este momento. Intentá nuevamente.');
        }
      } else {
        setError('No pudimos conectar. Revisá tu conexión.');
      }
    }
  }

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

  if (hecho) {
    return (
      <AuthShell
        titulo="¡Cuenta creada!"
        bajada="Ya estás adentro. Falta verificar tu correo."
        pie={<Link href="/catalogo">Explorar el catálogo</Link>}
      >
        <Alerta tipo="ok">{hecho.mensaje}</Alerta>
        {hecho.ajustes.length > 0 ? (
          <Alerta tipo="aviso">
            Ajustamos tu carrito:
            <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem' }}>
              {hecho.ajustes.map((a) => (
                <li key={a.producto_id}>{textoAjuste(a)}</li>
              ))}
            </ul>
          </Alerta>
        ) : null}
        <div style={{ display: 'grid', gap: '0.7rem', margin: '1rem 0' }}>
          {volver ? (
            <Link className="boton boton--primario boton--bloque" href={volver}>
              Continuar
            </Link>
          ) : (
            <>
              <Link className="boton boton--primario boton--bloque" href="/cuenta">
                Completar mi perfil pedagógico
              </Link>
              <Link className="boton boton--bloque" href="/catalogo">
                Explorar el catálogo
              </Link>
            </>
          )}
        </div>
        <p style={{ margin: 0, color: 'var(--tinta-suave)' }}>¿No te llegó el correo?</p>
        <button type="button" className="boton boton--bloque" onClick={() => void reenviar()} disabled={reenviando}>
          {reenviando ? 'Reenviando…' : 'Reenviar correo de verificación'}
        </button>
        <p role="status" style={{ margin: '0.6rem 0 0', minHeight: '1.4em' }}>
          {reenvio}
        </p>
      </AuthShell>
    );
  }

  const reglas = requisitosContrasena(datos.contrasena);
  const errTerminos = visible('acepta_terminos');

  return (
    <AuthShell
      titulo="Crear cuenta"
      bajada="Empezá a comprar juegos y sumate a la comunidad docente."
      pie={
        <>
          ¿Ya tenés cuenta? <Link href={login}>Ingresá</Link>
        </>
      }
    >
      <form onSubmit={(e) => void enviar(e)} noValidate>
        {error ? <Alerta tipo="error">{error}</Alerta> : null}
        {correoRepetido ? (
          <Alerta tipo="error">
            {correoRepetido}{' '}
            <Link href={login}>Iniciar sesión</Link> · <Link href="/recuperar">Recuperar contraseña</Link>
          </Alerta>
        ) : null}
        <Campo
          id="nombre_completo"
          name="nombre_completo"
          etiqueta="Nombre y apellido"
          autoComplete="name"
          required
          maxLength={150}
          error={visible('nombre_completo')}
          value={datos.nombre_completo}
          onChange={(e) => cambiar('nombre_completo', e.target.value)}
          onBlur={alSalir('nombre_completo')}
        />
        <Campo
          id="email"
          name="email"
          etiqueta="Correo electrónico"
          type="email"
          autoComplete="username"
          spellCheck={false}
          required
          placeholder="vos@escuela.edu.ar"
          error={visible('email')}
          value={datos.email}
          onChange={(e) => cambiar('email', e.target.value)}
          onBlur={alSalir('email')}
        />
        {/* Los requisitos van ARRIBA del campo (el teclado del celular no los tapa) y dicen su estado con texto, no solo con color. */}
        <ul id="contrasena-reglas" className="reglas-contrasena" aria-label="Requisitos de la contraseña">
          {reglas.map((r) => (
            <li key={r.id} className={r.cumplido ? 'reglas-contrasena__ok' : undefined}>
              <span aria-hidden="true">{r.cumplido ? '✓' : '○'}</span> {r.texto}
              <span className="visually-hidden">{r.cumplido ? ' (cumplido)' : ' (pendiente)'}</span>
            </li>
          ))}
        </ul>
        <Campo
          id="contrasena"
          name="contrasena"
          etiqueta="Contraseña"
          type="password"
          autoComplete="new-password"
          required
          aria-describedby="contrasena-reglas"
          error={visible('contrasena')}
          value={datos.contrasena}
          onChange={(e) => cambiar('contrasena', e.target.value)}
          onBlur={alSalir('contrasena')}
        />
        <Campo
          id="confirmar_contrasena"
          name="confirmar_contrasena"
          etiqueta="Confirmar contraseña"
          type="password"
          autoComplete="new-password"
          required
          error={visible('confirmar_contrasena')}
          value={datos.confirmar_contrasena}
          onChange={(e) => cambiar('confirmar_contrasena', e.target.value)}
          onBlur={alSalir('confirmar_contrasena')}
        />
        <div className="campo">
          <label className="campo__casilla" htmlFor="terminos">
            <input
              id="terminos"
              name="acepta_terminos"
              type="checkbox"
              required
              checked={datos.acepta_terminos}
              aria-invalid={errTerminos ? true : undefined}
              aria-describedby={errTerminos ? 'terminos-error' : undefined}
              onChange={(e) => cambiar('acepta_terminos', e.target.checked)}
              onBlur={alSalir('acepta_terminos')}
            />
            <span>
              Acepto los{' '}
              <a href="/terminos" target="_blank" rel="noopener">
                Términos y Condiciones
              </a>{' '}
              y la{' '}
              <a href="/privacidad" target="_blank" rel="noopener">
                Política de Privacidad
              </a>
              <span className="visually-hidden"> (se abren en una pestaña nueva)</span>.
            </span>
          </label>
          {errTerminos ? (
            <span className="campo__error" id="terminos-error">
              {errTerminos}
            </span>
          ) : null}
        </div>
        {/* V90 · campo trampa: fuera de pantalla (no display:none, para que los bots lo vean), sin foco ni autocompletado, ignorado por lectores de pantalla. */}
        <div className="trampa" aria-hidden="true">
          <label htmlFor="sitio_web">No completar este campo</label>
          <input id="sitio_web" name="sitio_web" type="text" tabIndex={-1} autoComplete="off" value={trampa} onChange={(e) => setTrampa(e.target.value)} />
        </div>
        <button className="boton boton--primario boton--bloque" type="submit" disabled={cargando}>
          {cargando ? 'Creando…' : 'Crear cuenta'}
        </button>
      </form>
    </AuthShell>
  );
}
