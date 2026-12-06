'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Alerta, Boton, Dialogo, IconoCerrar, IconoMenu, IconoAtras } from '@/components/ui';
import { ThemeToggle } from '@/components/theme-toggle';
import { type AjusteCarrito, api, CLAVE_AJUSTES_CARRITO } from '@/lib/api';
import { cantidadEnCarrito } from '@/lib/carrito';
import { EVENTO_CARRITO } from '@/lib/carrito-local';

/** Texto de la etiqueta del carrito: con unidades, también para lectores de pantalla (CU-10 paso 9). */
function etiquetaCarrito(cantidad: number): string {
  return cantidad > 0 ? `Carrito (${cantidad})` : 'Carrito';
}

const LINKS = [
  { href: '/catalogo', etiqueta: 'Catálogo' },
  { href: '/editoriales', etiqueta: 'Editoriales' },
  { href: '/encuestas', etiqueta: 'Encuestas' },
  { href: '/propuestas', etiqueta: 'Proponer un juego' },
  { href: '/carrito', etiqueta: 'Carrito' },
];

/**
 * Barra superior de toda la app (páginas públicas y autenticadas). Sabe si hay sesión iniciada
 * (CU-002/CU-004 vía `GET /me`) para mostrar "Cerrar sesión" en vez de "Ingresar" — CU-003
 * RN-001: el logout tiene que poder hacerse desde cualquier página donde el usuario esté logueado.
 */
export function SiteNav() {
  const router = useRouter();
  const pathname = usePathname();
  const [logueado, setLogueado] = useState<boolean | null>(null); // null = todavía no se sabe
  const [confirmando, setConfirmando] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const [movilAbierto, setMovilAbierto] = useState(false);
  const [enCarrito, setEnCarrito] = useState(0); // CU-10 paso 9: contador del ícono del carrito
  // CU-02 A6: cuenta con el correo sin verificar → aviso discreto con "Reenviar enlace".
  const [sinVerificar, setSinVerificar] = useState(false);
  const [reenvio, setReenvio] = useState<string | null>(null);
  const [reenviando, setReenviando] = useState(false);
  // CU-02 A5: ítems del carrito ajustados al fusionarlo; se avisan una sola vez.
  const [ajustes, setAjustes] = useState<AjusteCarrito[]>([]);

  useEffect(() => {
    let vivo = true;
    api
      .me()
      .then((p) => {
        if (!vivo) return;
        setLogueado(true);
        setSinVerificar(p.capacidades_limitadas);
      })
      .catch(() => vivo && setLogueado(false));
    try {
      const crudo = sessionStorage.getItem(CLAVE_AJUSTES_CARRITO);
      if (crudo !== null) {
        sessionStorage.removeItem(CLAVE_AJUSTES_CARRITO);
        const lista: unknown = JSON.parse(crudo);
        if (Array.isArray(lista)) setAjustes(lista as AjusteCarrito[]);
      }
    } catch {
      /* sin sessionStorage o contenido dañado: no hay aviso */
    }
    return () => {
      vivo = false;
    };
  }, []);

  async function reenviarVerificacion(): Promise<void> {
    setReenviando(true);
    try {
      const r = await api.reenviarVerificacion();
      setReenvio(r.mensaje);
      if (r.ya_verificada) setSinVerificar(false);
    } catch {
      setReenvio('No pudimos reenviar el correo ahora. Probá de nuevo en unos minutos.');
    } finally {
      setReenviando(false);
    }
  }

  // CU-10 paso 9: el contador se carga al abrir y se actualiza cuando cualquier pantalla opera el carrito.
  useEffect(() => {
    let vivo = true;
    cantidadEnCarrito().then((n) => vivo && setEnCarrito(n));
    const alCambiar = (e: Event): void => setEnCarrito((e as CustomEvent<number>).detail);
    window.addEventListener(EVENTO_CARRITO, alCambiar);
    return () => {
      vivo = false;
      window.removeEventListener(EVENTO_CARRITO, alCambiar);
    };
  }, []);

  // El menú mobile se cierra al navegar — evita quedar abierto tapando la página siguiente.
  useEffect(() => {
    setMovilAbierto(false);
  }, [pathname]);

  async function confirmarSalida(): Promise<void> {
    setSaliendo(true);
    try {
      await api.logout(); // A2/A4: si el backend falla, igual se completa el logout local
    } finally {
      setConfirmando(false);
      setSaliendo(false);
      router.push('/'); // RN-006: siempre a home, nunca deja al usuario en una página autenticada
    }
  }

  const accionSesion = logueado ? (
    <>
      <Link className="boton boton--fantasma" href="/cuenta">
        Mi cuenta
      </Link>
      <Boton variante="primario" onClick={() => setConfirmando(true)}>
        Cerrar sesión
      </Boton>
    </>
  ) : logueado === false ? (
    <Boton variante="primario" href="/login">
      Ingresar
    </Boton>
  ) : null;

  return (
    <>
      {/* WCAG 2.4.1: primer elemento enfocable; aparece al recibir foco con Tab. */}
      <a className="saltar-contenido" href="#contenido">
        Saltar al contenido
      </a>
      <header className="nav">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
          <button
            type="button"
            onClick={() => router.back()}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--tinta-suave)',
              padding: '0.2rem',
            }}
            aria-label="Volver"
          >
            <IconoAtras size={22} />
          </button>
          <Link className="marca" href="/" style={{ textDecoration: 'none' }}>
            <span className="marca__ficha" aria-hidden="true" />
            Acalud
          </Link>
        </div>

        <nav className="nav__acciones" aria-label="Principal">
          {LINKS.map((l) => (
            <Link key={l.href} className="boton boton--fantasma" href={l.href}>
              {l.href === '/carrito' ? etiquetaCarrito(enCarrito) : l.etiqueta}
            </Link>
          ))}
          {accionSesion}
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <ThemeToggle />
          <button
            type="button"
            className="nav__hamburguesa"
          aria-expanded={movilAbierto}
          aria-controls="nav-movil"
          aria-label={movilAbierto ? 'Cerrar menú' : 'Abrir menú'}
          onClick={() => setMovilAbierto((v) => !v)}
        >
          {movilAbierto ? <IconoCerrar /> : <IconoMenu />}
        </button>
        </div>
      </header>

      {sinVerificar ? (
        <div className="aviso-verificacion" role="region" aria-label="Verificación del correo">
          <p>
            Verificá tu correo para habilitar las funciones institucionales.{' '}
            <button type="button" className="enlace-boton" onClick={() => void reenviarVerificacion()} disabled={reenviando}>
              {reenviando ? 'Reenviando…' : 'Reenviar enlace'}
            </button>
          </p>
          <p role="status" className="aviso-verificacion__estado">
            {reenvio}
          </p>
        </div>
      ) : null}

      {ajustes.length > 0 ? (
        <div className="contenedor" style={{ paddingTop: '1rem' }}>
          <Alerta tipo="aviso">
            Ajustamos tu carrito al ingresar:
            <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem' }}>
              {ajustes.map((a) => (
                <li key={a.producto_id}>
                  {a.motivo === 'no_disponible'
                    ? `${a.nombre ?? 'Un juego'}: ya no está disponible, así que no lo sumamos.`
                    : `${a.nombre ?? 'Un juego'}: sumamos ${a.aplicado} de ${a.solicitado} unidades, que es lo que hay en stock.`}
                </li>
              ))}
            </ul>
          </Alerta>
        </div>
      ) : null}

      {movilAbierto ? (
        <nav id="nav-movil" className="nav__movil" aria-label="Principal (mobile)">
          {LINKS.map((l) => (
            <Link key={l.href} className="nav__movil-link" href={l.href}>
              {l.href === '/carrito' ? etiquetaCarrito(enCarrito) : l.etiqueta}
            </Link>
          ))}
          <div className="nav__movil-sesion">{accionSesion}</div>
        </nav>
      ) : null}

      <Dialogo
        abierto={confirmando}
        onCerrar={() => setConfirmando(false)}
        titulo="¿Cerrar sesión?"
        acciones={
          <>
            <Boton variante="fantasma" onClick={() => setConfirmando(false)} disabled={saliendo}>
              No, cancelar
            </Boton>
            <Boton variante="peligro" onClick={confirmarSalida} cargando={saliendo}>
              Sí, cerrar sesión
            </Boton>
          </>
        }
      >
        <p>Vas a salir de tu cuenta en este dispositivo.</p>
      </Dialogo>
    </>
  );
}

/** Precio en pesos argentinos, sin centavos. */
export function precioARS(valor: number): string {
  return valor.toLocaleString('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  });
}
