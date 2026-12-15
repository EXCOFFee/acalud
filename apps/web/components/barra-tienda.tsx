import Link from 'next/link';
import { IconoCarrito, IconoDado, IconoInicio, IconoUsuarios } from '@/components/ui';

interface Props {
  ruta: string;
  enCarrito: number;
  /** null = todavía no se sabe si hay sesión. */
  logueado: boolean | null;
}

/**
 * V138 · Barra inferior de la web en el celular (reunión del 14/12: «en vez del menú hamburguesa, los
 * íconos abajo», como en Casa Ludus). Solo se ve en pantallas chicas (CSS) y solo en la web: la APK
 * tiene su propia `BarraInferior`. Usa los datos que ya calcula `SiteNav`, sin pedir nada nuevo a la API.
 */
export function BarraTienda({ ruta, enCarrito, logueado }: Props) {
  const enCuenta = ruta === '/cuenta' || ruta.startsWith('/cuenta/') || ruta === '/login';
  const destinos = [
    { href: '/', etiqueta: 'Inicio', Icono: IconoInicio, actual: ruta === '/' },
    { href: '/catalogo', etiqueta: 'Catálogo', Icono: IconoDado, actual: ruta === '/catalogo' || ruta.startsWith('/catalogo/') },
    { href: '/carrito', etiqueta: 'Carrito', Icono: IconoCarrito, actual: ruta === '/carrito' },
    // Mientras la sesión no está confirmada se va a /login (que redirige si ya hay sesión), nunca a una pantalla privada (V140).
    { href: logueado === true ? '/cuenta' : '/login', etiqueta: 'Cuenta', Icono: IconoUsuarios, actual: enCuenta },
  ];

  return (
    <nav className="barra-tienda" aria-label="Secciones de la tienda">
      <ul className="barra-inferior__lista">
        {destinos.map(({ href, etiqueta, Icono, actual }) => (
          <li key={etiqueta}>
            <Link
              className="barra-inferior__enlace"
              href={href}
              aria-current={actual ? 'page' : undefined}
              // CU-10 paso 9: el lector de pantalla también escucha cuántas unidades hay.
              aria-label={etiqueta === 'Carrito' && enCarrito > 0 ? `Carrito (${enCarrito})` : undefined}
            >
              <span className="barra-tienda__icono">
                <Icono />
                {etiqueta === 'Carrito' && enCarrito > 0 ? (
                  <span className="barra-tienda__contador" aria-hidden="true">
                    {enCarrito > 99 ? '99+' : enCarrito}
                  </span>
                ) : null}
              </span>
              <span>{etiqueta}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
