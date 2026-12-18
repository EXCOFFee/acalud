'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { SiteNav } from '@/components/site-nav';
import { Alerta, Boton, Campo } from '@/components/ui';
import { api, ApiError, type CambioCorreoPendiente } from '@/lib/api';
import { useCambiosSinGuardar } from '@/lib/sesion-local';

type Campos = 'nuevo_email' | 'confirmar_email' | 'contrasena';
type Errores = Partial<Record<Campos, string | undefined>>;
const IR_A_LOGIN = `/login?volver=${encodeURIComponent('/cuenta/correo')}`;
const FORMATO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ORDEN: Campos[] = ['nuevo_email', 'confirmar_email', 'contrasena'];
const ID: Record<Campos, string> = { nuevo_email: 'correo-nuevo', confirmar_email: 'correo-confirmar', contrasena: 'correo-contrasena' };

const formatoVence = (iso: string): string =>
  new Intl.DateTimeFormat('es-AR', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso));

/**
 * CU-06 (v2) · Cambiar correo electrónico: nuevo correo, confirmación y contraseña actual. El correo
 * vigente no cambia hasta abrir el enlace enviado a la casilla nueva (RN-06.2). Con una solicitud
 * pendiente se ofrece reenviar el enlace o cancelarla (paso 2, A6).
 */
export default function CambiarCorreoPage() {
  const router = useRouter();
  const [vista, setVista] = useState<CambioCorreoPendiente | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'listo' | 'error'>('cargando');
  const [datos, setDatos] = useState({ nuevo_email: '', confirmar_email: '', contrasena: '' });
  const [errores, setErrores] = useState<Errores>({});
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error' | 'aviso'; texto: string; recuperar?: boolean } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [trabajando, setTrabajando] = useState(false);

  const cargar = useCallback(async (): Promise<void> => {
    try {
      setVista(await api.verCambioCorreo());
      setEstado('listo');
    } catch (err) {
      // A1 · sin sesión: se vuelve a ingresar y se regresa acá.
      if (err instanceof ApiError && err.status === 401) router.replace(IR_A_LOGIN);
      else setEstado('error');
    }
  }, [router]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useCambiosSinGuardar(datos.nuevo_email !== '' || datos.confirmar_email !== '' || datos.contrasena !== '');

  function validar(): Errores {
    const e: Errores = {};
    const nuevo = datos.nuevo_email.trim().toLowerCase();
    if (!FORMATO.test(nuevo)) e.nuevo_email = 'Ingresá un correo electrónico válido, con el formato vos@escuela.edu.ar.';
    else if (vista !== null && nuevo === vista.email_actual.toLowerCase()) e.nuevo_email = 'El nuevo correo debe ser diferente al correo actual.';
    if (datos.confirmar_email.trim().toLowerCase() !== nuevo) e.confirmar_email = 'Los correos ingresados no coinciden.';
    if (datos.contrasena === '') e.contrasena = 'Ingresá tu contraseña actual.';
    return e;
  }

  const enfocar = (e: Errores): void => {
    const primero = ORDEN.find((c) => e[c]);
    if (primero) document.getElementById(ID[primero])?.focus();
  };

  async function enviar(ev: FormEvent<HTMLFormElement>): Promise<void> {
    ev.preventDefault();
    setAviso(null);
    const hallados = validar();
    setErrores(hallados);
    if (Object.keys(hallados).length > 0) {
      enfocar(hallados);
      return;
    }
    setEnviando(true);
    try {
      const r = await api.cambioCorreo({
        nuevo_email: datos.nuevo_email.trim(),
        confirmar_email: datos.confirmar_email.trim(),
        contrasena: datos.contrasena,
      });
      setDatos({ nuevo_email: '', confirmar_email: '', contrasena: '' });
      setAviso({ tipo: 'ok', texto: r.mensaje });
      await cargar();
    } catch (err) {
      setDatos((d) => ({ ...d, contrasena: '' }));
      if (err instanceof ApiError && err.status === 429) {
        setAviso({ tipo: 'error', texto: err.problema.detail ?? 'Hiciste demasiados intentos. Esperá unos minutos.', recuperar: true });
      } else if (err instanceof ApiError && (err.status === 401 || err.status === 422) && err.problema.errores?.length) {
        // A2, A3, A4: un mensaje por campo; la contraseña se limpia y se conserva el resto.
        const porCampo: Errores = {};
        for (const x of err.problema.errores) {
          if (x.campo === 'nuevo_email' || x.campo === 'confirmar_email' || x.campo === 'contrasena') porCampo[x.campo] = x.mensaje;
        }
        setErrores(porCampo);
        enfocar(porCampo);
      } else if (err instanceof ApiError && err.status === 401) {
        router.replace(IR_A_LOGIN);
        return;
      } else {
        setAviso({ tipo: 'error', texto: 'No pudimos procesar el cambio por un problema de conexión. Tus datos siguen acá: intentá nuevamente.' });
      }
    } finally {
      setEnviando(false);
    }
  }

  async function accionPendiente(accion: 'reenviar' | 'cancelar'): Promise<void> {
    setAviso(null);
    setTrabajando(true);
    try {
      const r = accion === 'reenviar' ? await api.reenviarCambioCorreo() : await api.cancelarCambioCorreo();
      setAviso({ tipo: 'ok', texto: r.mensaje });
      await cargar();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.replace(IR_A_LOGIN);
      else if (err instanceof ApiError && err.status === 410) {
        setAviso({ tipo: 'aviso', texto: err.problema.detail ?? 'La solicitud ya no está vigente.' });
        await cargar();
      } else setAviso({ tipo: 'error', texto: err instanceof ApiError ? (err.problema.detail ?? 'No pudimos completar la acción.') : 'No pudimos conectar. Intentá nuevamente.' });
    } finally {
      setTrabajando(false);
    }
  }

  const cambiar = (campo: Campos, valor: string): void => {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores((x) => ({ ...x, [campo]: undefined }));
  };

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ maxWidth: '40rem' }}>
        <p className="eyebrow">Tu cuenta · Seguridad</p>
        <h1 style={{ fontSize: '2rem', margin: '0.2rem 0 1rem' }}>Cambiar correo electrónico</h1>

        {estado === 'cargando' ? <p style={{ color: 'var(--tinta-suave)' }}>Cargando…</p> : null}
        {estado === 'error' ? (
          <Alerta tipo="error">
            No pudimos cargar esta pantalla. <Link href="/cuenta/correo">Reintentar</Link>.
          </Alerta>
        ) : null}

        {estado === 'listo' && vista !== null ? (
          <>
            {aviso ? (
              <Alerta tipo={aviso.tipo}>
                {aviso.texto}
                {aviso.recuperar ? (
                  <>
                    {' '}
                    <Link href="/recuperar">Restablecer mi contraseña</Link>
                  </>
                ) : null}
              </Alerta>
            ) : null}

            {vista.pendiente ? (
              <section className="tarjeta" aria-labelledby="correo-pendiente" style={{ marginBottom: '1.2rem' }}>
                <h2 id="correo-pendiente" style={{ fontSize: '1.15rem', margin: '0 0 0.4rem' }}>
                  Cambio pendiente de confirmar
                </h2>
                <p style={{ margin: '0 0 0.8rem' }}>
                  Esperamos que confirmes <strong>{vista.pendiente.nuevo_email}</strong> desde el enlace que te enviamos. Vence el {formatoVence(vista.pendiente.vence_en)}. Tu correo actual (
                  {vista.email_actual}) sigue vigente.
                </p>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <Boton variante="fantasma" type="button" cargando={trabajando} onClick={() => void accionPendiente('reenviar')}>
                    Reenviar enlace
                  </Boton>
                  <Boton variante="fantasma" type="button" disabled={trabajando} onClick={() => void accionPendiente('cancelar')}>
                    Cancelar solicitud
                  </Boton>
                </div>
              </section>
            ) : null}

            <form className="tarjeta" onSubmit={(e) => void enviar(e)} noValidate aria-label="Solicitar cambio de correo">
              <div className="dato">
                <span className="dato__k">Correo electrónico actual</span>
                <span className="dato__v">{vista.email_actual}</span>
              </div>
              <Campo
                id={ID.nuevo_email}
                name="nuevo_email"
                etiqueta="Nuevo correo electrónico"
                type="email"
                autoComplete="off"
                spellCheck={false}
                required
                error={errores.nuevo_email}
                value={datos.nuevo_email}
                onChange={(e) => cambiar('nuevo_email', e.target.value)}
              />
              <Campo
                id={ID.confirmar_email}
                name="confirmar_email"
                etiqueta="Confirmar nuevo correo electrónico"
                type="email"
                autoComplete="off"
                spellCheck={false}
                required
                error={errores.confirmar_email}
                value={datos.confirmar_email}
                onChange={(e) => cambiar('confirmar_email', e.target.value)}
              />
              <Campo
                id={ID.contrasena}
                name="contrasena"
                etiqueta="Contraseña actual"
                type="password"
                autoComplete="current-password"
                required
                ayuda="La pedimos para confirmar que sos vos."
                error={errores.contrasena}
                value={datos.contrasena}
                onChange={(e) => cambiar('contrasena', e.target.value)}
              />
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <button className="boton boton--primario" type="submit" disabled={enviando}>
                  {enviando ? 'Enviando…' : 'Solicitar cambio de correo'}
                </button>
                <Link className="boton boton--fantasma" href="/cuenta">
                  Volver a mi cuenta
                </Link>
              </div>
            </form>
          </>
        ) : null}
      </main>
    </>
  );
}
