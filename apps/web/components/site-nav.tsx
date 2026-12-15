'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Alerta,
  Boton,
  Dialogo,
  IconoAtras,
  IconoCarrito,
  IconoCerrar,
  IconoCorreo,
  IconoDado,
  IconoInicio,
  IconoLibro,
  IconoMenu,
  IconoNotas,
  IconoUsuarios,
} from '@/components/ui';
import { BarraTienda } from '@/components/barra-tienda';
import { ThemeToggle } from '@/components/theme-toggle';
import { type AjusteCarrito, api, CLAVE_AJUSTES_CARRITO, EVENTO_PERFIL } from '@/lib/api';
import { cantidadEnCarrito } from '@/lib/carrito';
import { avisarCambioCarrito, EVENTO_CARRITO, vaciarCarritoLocal } from '@/lib/carrito-local';
import { ES_MOVIL, INICIO_MOVIL } from '@/lib/plataforma';
import {
  alCerrarseEnOtraPestana,
  AVISO_CERRADA,
  AVISO_SIN_CONFIRMAR,
  AVISO_YA_CERRADA,
  type AvisoSalida,
  avisarSalidaAOtrasPestanas,
  destinoTrasSalir,
  esRutaPrivada,
  guardarAvisoSalida,
  hayCambiosSinGuardar,
  limpiarMemoriaDePestana,
  tomarAvisoSalida,
} from '@/lib/sesion-local';
import { LogoAcalud } from '@/components/marca';

/** Texto de la etiqueta del carrito: con unidades, también para lectores de pantalla (CU-10 paso 9). */
function etiquetaCarrito(cantidad: number): string {
  return cantidad > 0 ? `Carrito (${cantidad})` : 'Carrito';
}

/** V137: cada link lleva su ícono (pedido de la reunión del 14/12); en la APK, los mismos de la barra inferior. */
const LINKS: ReadonlyArray<{ href: string; etiqueta: string; Icono: typeof IconoDado }> = ES_MOVIL
  ? // APK (ADR-006, V99): solo el Módulo B; ni tienda ni carrito.
    [
      { href: INICIO_MOVIL, etiqueta: 'Inicio', Icono: IconoInicio },
      { href: '/institucion/ludoteca', etiqueta: 'Ludoteca', Icono: IconoDado },
      { href: '/mis-sesiones', etiqueta: 'Mis sesiones', Icono: IconoNotas },
    ]
  : [
      { href: '/catalogo', etiqueta: 'Catálogo', Icono: IconoDado },
      { href: '/editoriales', etiqueta: 'Editoriales', Icono: IconoLibro },
      { href: '/#quienes-somos', etiqueta: 'Nosotros', Icono: IconoUsuarios },
      { href: '/#contacto', etiqueta: 'Contacto', Icono: IconoCorreo },
      { href: '/carrito', etiqueta: 'Carrito', Icono: IconoCarrito },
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
  // CU-05 paso 10: el nombre visible se actualiza apenas se guarda el perfil.
  const [nombreVisible, setNombreVisible] = useState('');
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
  // CU-03: aviso tras cerrar sesión ("Cerraste tu sesión de forma segura."), visible en la pantalla de destino.
  const [aviso, setAviso] = useState<AvisoSalida | null>(null);
  const avisoEn = useRef<string | null>(null);
  const rutaActual = useRef(pathname);
  rutaActual.current = pathname;

  useEffect(() => {
    let vivo = true;
    api
      .meSiHaySesion()
      .then((p) => {
        if (!vivo) return;
        setLogueado(true);
        setNombreVisible(`${p.nombre} ${p.apellido}`.trim());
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

  useEffect(() => {
    const alCambiar = (e: Event): void => setNombreVisible(String((e as CustomEvent<string>).detail));
    window.addEventListener(EVENTO_PERFIL, alCambiar);
    return () => window.removeEventListener(EVENTO_PERFIL, alCambiar);
  }, []);

  // CU-10 paso 9: el contador se carga al abrir y se actualiza cuando cualquier pantalla opera el carrito.
  useEffect(() => {
    if (ES_MOVIL) return; // la APK no tiene carrito (CU-02 A8)
    let vivo = true;
    cantidadEnCarrito().then((n) => vivo && setEnCarrito(n));
    const alCambiar = (e: Event): void => setEnCarrito((e as CustomEvent<number>).detail);
    window.addEventListener(EVENTO_CARRITO, alCambiar);
    return () => {
      vivo = false;
      window.removeEventListener(EVENTO_CARRITO, alCambiar);
    };
  }, []);

  // CU-03: el aviso de salida se muestra una vez, en la pantalla a la que se llegó, y se va al navegar.
  useEffect(() => {
    const guardado = tomarAvisoSalida();
    if (guardado !== null) {
      setAviso(guardado);
      avisoEn.current = pathname;
    } else if (avisoEn.current !== null && avisoEn.current !== pathname) {
      setAviso(null);
      avisoEn.current = null;
    }
  }, [pathname]);

  // CU-03 A3 y A4: ante un cierre en otra pestaña, o al volver con "Atrás" a una pantalla guardada por
  // el navegador, se comprueba la sesión y se saca al usuario de las vistas privadas.
  useEffect(() => {
    const soltarOtraPestana = alCerrarseEnOtraPestana(() => {
      limpiarMemoriaDePestana();
      vaciarCarritoLocal();
      avisarCambioCarrito(0);
      setLogueado(false);
      setSinVerificar(false);
      setConfirmando(false);
      if (esRutaPrivada(rutaActual.current)) {
        guardarAvisoSalida(AVISO_YA_CERRADA);
        router.replace(destinoTrasSalir(rutaActual.current));
      }
    });
    const alVolver = (e: PageTransitionEvent): void => {
      if (!e.persisted) return;
      api
        .meSiHaySesion()
        .then(() => setLogueado(true))
        .catch(() => {
          setLogueado(false);
          if (esRutaPrivada(rutaActual.current)) router.replace(destinoTrasSalir(rutaActual.current));
        });
    };
    window.addEventListener('pageshow', alVolver);
    return () => {
      soltarOtraPestana();
      window.removeEventListener('pageshow', alVolver);
    };
  }, [router]);

  // El menú mobile se cierra al navegar — evita quedar abierto tapando la página siguiente.
  useEffect(() => {
    setMovilAbierto(false);
  }, [pathname]);

  /** Paso 2: sin cambios sin guardar el cierre es inmediato; con cambios se pide confirmar (A1). */
  function pedirSalida(): void {
    if (hayCambiosSinGuardar()) setConfirmando(true);
    else void cerrarSesion();
  }

  /**
   * Pasos 3 a 8. `api.logout` limpia el dispositivo aunque el servidor no responda (A2/A5). Desde la
   * tienda se vuelve al catálogo; desde la ludoteca o el Backoffice, y ante A2/A5, al acceso (RN-03.4).
   */
  async function cerrarSesion(): Promise<void> {
    setSaliendo(true);
    const resultado = await api.logout();
    avisarSalidaAOtrasPestanas();
    limpiarMemoriaDePestana();
    const destino = resultado === 'cerrada' ? destinoTrasSalir(pathname) : '/login';
    guardarAvisoSalida(resultado === 'cerrada' ? AVISO_CERRADA : resultado === 'ya_cerrada' ? AVISO_YA_CERRADA : AVISO_SIN_CONFIRMAR);
    setLogueado(false);
    setSinVerificar(false);
    setConfirmando(false);
    setSaliendo(false);
    router.replace(destino); // replace: "Atrás" no vuelve a la pantalla privada
    if (destino === pathname) {
      // Misma ruta: no cambia el pathname, así que el aviso se toma acá.
      setAviso(tomarAvisoSalida());
      avisoEn.current = pathname;
    }
  }

  /** V128: la página actual se marca con `aria-current` (la ficha ámbar del CSS); las internas cuentan. */
  const actual = (href: string): 'page' | undefined =>
    pathname === href || pathname.startsWith(`${href}/`) ? 'page' : undefined;

  // V128: un solo botón destacado. Sin sesión es «Ingresar»; con sesión, la cuenta es un link más y
  // «Cerrar sesión» queda como fantasma, para que no compita con las acciones de la página.
  const accionSesion = logueado ? (
    <>
      {ES_MOVIL ? null : ( // la cuenta B2C (perfil, pedidos, favoritos) es de la web
        <Link
          className="nav__link"
          href="/cuenta"
          aria-current={actual('/cuenta')}
          aria-label={nombreVisible ? `${nombreVisible} (Mi cuenta)` : undefined}
        >
          {nombreVisible ? <span className="nav__nombre">{nombreVisible}</span> : 'Mi cuenta'}
        </Link>
      )}
      <Boton variante="fantasma" onClick={pedirSalida} cargando={saliendo}>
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
      {/* V138: `nav--tienda` = web; en el celular cambia la hamburguesa por la barra inferior. */}
      <header className={ES_MOVIL ? 'nav' : 'nav nav--tienda'}>
        <div className="nav__inicio">
          {ES_MOVIL ? ( // V128: en la web el navegador ya tiene «Atrás»; en la APK se mantiene
            <button type="button" className="nav__volver" onClick={() => router.back()} aria-label="Volver">
              <IconoAtras size={22} />
            </button>
          ) : null}
          <Link className="marca" href="/">
            <LogoAcalud />
            Acalud
          </Link>
        </div>

        <nav className="nav__enlaces" aria-label="Principal">
          {LINKS.map((l) => (
            <Link key={l.href} className="nav__link" href={l.href} aria-current={actual(l.href)}>
              <l.Icono size={18} />
              {l.href === '/carrito' ? etiquetaCarrito(enCarrito) : l.etiqueta}
            </Link>
          ))}
        </nav>

        <div className="nav__fin">
          <div className="nav__sesion">{accionSesion}</div>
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

      {aviso !== null ? (
        <div className="contenedor" style={{ paddingTop: '1rem' }}>
          <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta>
        </div>
      ) : null}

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
            <Link
              key={l.href}
              className="nav__movil-link"
              href={l.href}
              aria-current={actual(l.href)}
              // V137: los anclas de la portada (#contacto) no cambian la ruta; el menú se cierra igual.
              onClick={() => setMovilAbierto(false)}
            >
              <l.Icono size={18} />
              {l.href === '/carrito' ? etiquetaCarrito(enCarrito) : l.etiqueta}
            </Link>
          ))}
          <div className="nav__movil-sesion">{accionSesion}</div>
        </nav>
      ) : null}

      <Dialogo
        abierto={confirmando}
        onCerrar={() => setConfirmando(false)}
        titulo="Tenés cambios sin guardar"
        acciones={
          <>
            <Boton variante="fantasma" onClick={() => setConfirmando(false)} disabled={saliendo}>
              Permanecer en la página
            </Boton>
            <Boton variante="peligro" onClick={() => void cerrarSesion()} cargando={saliendo}>
              Cerrar sesión igual
            </Boton>
          </>
        }
      >
        <p>Si cerrás sesión ahora, se van a perder los cambios que no guardaste.</p>
      </Dialogo>

      {ES_MOVIL ? null : <BarraTienda ruta={pathname} enCarrito={enCarrito} logueado={logueado} />}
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
