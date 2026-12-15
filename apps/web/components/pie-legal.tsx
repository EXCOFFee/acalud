import Link from 'next/link';
import { LogoAcalud } from '@/components/marca';
import { IconoInstagram, IconoLinkedin, IconoYoutube } from '@/components/ui';
import { CORREO_CONTACTO, HORARIO_ATENCION, REDES, type RedSocial } from '@/lib/institucional';
import { ES_MOVIL } from '@/lib/plataforma';

const ICONO_RED: Record<RedSocial, typeof IconoInstagram> = {
  instagram: IconoInstagram,
  linkedin: IconoLinkedin,
  youtube: IconoYoutube,
};

/** V134: columnas del pie de la web, cada una con su subtítulo (pedido de la reunión del 14/12). */
const COLUMNAS = [
  {
    id: 'pie-acalud',
    titulo: 'Acalud',
    links: [
      { href: '/#quienes-somos', texto: 'Quiénes somos' },
      { href: '/#servicios', texto: 'Servicios' },
      { href: '/#caracteristicas', texto: 'Características' },
      { href: '/#contacto', texto: 'Contacto' },
    ],
  },
  {
    id: 'pie-tienda',
    titulo: 'Tienda',
    links: [
      { href: '/catalogo', texto: 'Catálogo' },
      { href: '/editoriales', texto: 'Editoriales' },
      { href: '/carrito', texto: 'Carrito' },
    ],
  },
  {
    id: 'pie-escuelas',
    titulo: 'Escuelas',
    links: [
      { href: '/institucion/registrar', texto: 'Registrar mi institución' },
      { href: '/registro', texto: 'Crear cuenta' },
    ],
  },
];

/**
 * Pie global: enlaces a los textos legales, visibles en todas las pantallas. V131: en la web suma la
 * marca y los enlaces del sitio. V134: columnas con subtítulos, contacto y redes. La APK (ADR-006)
 * no tiene tienda, así que ahí quedan solo los legales.
 */
export function PieLegal() {
  return (
    <footer className="pie-legal">
      {ES_MOVIL ? null : (
        <div className="pie-legal__sitio">
          <div className="pie-legal__marca">
            <Link className="marca" href="/">
              <LogoAcalud />
              Acalud
            </Link>
            <p>Juegos de mesa educativos para el aula y la casa.</p>
            <ul className="pie-legal__redes">
              {REDES.map(({ red, nombre, url }) => {
                const Icono = ICONO_RED[red];
                return (
                  <li key={red}>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${nombre} (se abre en otra pestaña)`}
                    >
                      <Icono size={22} />
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
          {COLUMNAS.map((c) => (
            <nav key={c.id} className="pie-legal__columna" aria-labelledby={c.id}>
              <h2 id={c.id}>{c.titulo}</h2>
              <ul>
                {c.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href}>{l.texto}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
          <div className="pie-legal__columna">
            <h2>Contacto</h2>
            <ul>
              <li>
                <a href={`mailto:${CORREO_CONTACTO}`}>{CORREO_CONTACTO}</a>
              </li>
              <li>{HORARIO_ATENCION}</li>
            </ul>
          </div>
        </div>
      )}
      <nav aria-label="Información legal">
        <Link href="/terminos">Términos y Condiciones</Link>
        <Link href="/privacidad">Política de Privacidad</Link>
      </nav>
      <p>Acalud · Proyecto académico, Escuela Da Vinci</p>
    </footer>
  );
}
