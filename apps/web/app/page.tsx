import Link from 'next/link';
import { PistaTablero } from '@/components/pista-tablero';
import { SiteNav } from '@/components/site-nav';
import { IrA } from '@/components/guarda-movil';
import { FormularioContacto } from '@/components/formulario-contacto';
import { JuegosDestacados } from '@/components/juegos-destacados';
import { TapaJuego } from '@/components/tapa-juego';
import {
  IconoCarrito,
  IconoCorreo,
  IconoEscanear,
  IconoEscuela,
  IconoGraficoLinea,
  IconoLibro,
  IconoReloj,
  IconoTelefono,
  IconoUsuarios,
} from '@/components/ui';
import { CORREO_CONTACTO, HORARIO_ATENCION, TELEFONO_CONTACTO } from '@/lib/institucional';
import { ES_MOVIL, INICIO_MOVIL } from '@/lib/plataforma';

/** V131: tres cajas de muestra para el collage del hero (decorativo; las materias son las del catálogo). */
const COLLAGE = [
  { semilla: 'portada-mate', materias: ['Matemática'] },
  { semilla: 'portada-lengua', materias: ['Lengua'] },
  { semilla: 'portada-progra', materias: ['Programación'] },
];

/** V135 «Quiénes somos» (reunión del 14/12): qué es Acalud, sin cifras ni testimonios inventados. */
const NOSOTROS = [
  {
    termino: 'Misión',
    definicion: 'Que los juegos de mesa entren al aula con un propósito pedagógico y que se pueda ver cuánto se usan.',
  },
  {
    termino: 'Para quién',
    definicion: 'Docentes, familias y escuelas que buscan juegos por nivel, materia y habilidad.',
  },
  {
    termino: 'Cómo',
    definicion: 'Una tienda con editoriales argentinas y una ludoteca escolar con su propia app.',
  },
];

/** V135 «Servicios»: cada uno es una función que existe hoy y lleva a su pantalla (V131 «Para escuelas» quedó acá). */
const SERVICIOS = [
  {
    grupo: 'Para familias y docentes',
    items: [
      {
        Icono: IconoCarrito,
        titulo: 'Tienda de juegos educativos',
        texto: 'Comprás con Mercado Pago o transferencia y seguís el pedido desde tu cuenta.',
        href: '/catalogo',
        accion: 'Ver catálogo',
      },
      {
        Icono: IconoLibro,
        titulo: 'Editoriales argentinas',
        texto: 'La línea propia de Acalud y editoriales aliadas, cada una con sus juegos.',
        href: '/editoriales',
        accion: 'Ver editoriales',
      },
      {
        Icono: IconoUsuarios,
        titulo: 'Reseñas pedagógicas',
        texto: 'Docentes que compraron un juego cuentan cómo les funcionó en clase.',
        href: '/catalogo',
        accion: 'Buscar un juego',
      },
    ],
  },
  {
    grupo: 'Para escuelas',
    items: [
      {
        Icono: IconoEscuela,
        titulo: 'Una ludoteca propia',
        texto: 'Registrás la institución y armás su ludoteca con los juegos que tienen en la escuela.',
        href: '/institucion/registrar',
        accion: 'Registrar mi institución',
      },
      {
        Icono: IconoEscanear,
        titulo: 'La app con escáner',
        texto: 'En Android, el préstamo y la devolución de cada caja se hacen escaneando su etiqueta.',
        href: '/institucion/registrar',
        accion: 'Empezar con la escuela',
      },
      {
        Icono: IconoGraficoLinea,
        titulo: 'Sesiones que se miden',
        texto: 'Cada docente carga las sesiones jugadas y la escuela ve el reporte pedagógico.',
        href: '/institucion/registrar',
        accion: 'Conocer el reporte',
      },
    ],
  },
];

/** V135 «Características»: ficha técnica de la plataforma, en el mismo tono que la ficha de cada juego (V130). */
const CARACTERISTICAS = [
  { nombre: 'Búsqueda pedagógica', valor: 'Filtros por nivel educativo, materia, habilidad blanda y editorial.' },
  { nombre: 'Accesible', valor: 'Pensada para WCAG 2.1 AA: teclado, lectores de pantalla y buen contraste.' },
  { nombre: 'Claro u oscuro', valor: 'Respeta el tema de tu dispositivo y se puede cambiar a mano.' },
  { nombre: 'Android', valor: 'App de la ludoteca con escáner de QR y código de barras.' },
  { nombre: 'Varias escuelas', valor: 'Un docente puede trabajar en más de una institución con la misma cuenta.' },
  { nombre: 'Pagos', valor: 'Mercado Pago o transferencia bancaria con comprobante.' },
];

export default function Home() {
  // ADR-006 (V99): la APK no tiene portada de la tienda; arranca en el inicio del Módulo B.
  if (ES_MOVIL) return <IrA destino={INICIO_MOVIL} />;
  return (
    <>
      {/* V128: la misma barra que el resto del sitio (antes la portada tenía la suya). */}
      <SiteNav />

      <main id="contenido" tabIndex={-1} className="portada">
        <section className="portada__hero contenedor contenedor--ancho" aria-labelledby="portada-titulo">
          <div className="portada__texto">
            <h1 id="portada-titulo">Del tablero al aula, con datos.</h1>
            <p className="portada__frase">
              Comprá juegos de mesa educativos, sumate a la comunidad docente y medí el uso real de cada juego en clase.
            </p>
            <div className="portada__acciones">
              <Link className="boton boton--primario" href="/catalogo">
                Ver catálogo
              </Link>
              <Link className="boton boton--fantasma" href="/registro">
                Crear cuenta
              </Link>
            </div>
          </div>
          <div className="portada__collage" aria-hidden="true">
            {COLLAGE.map((c) => (
              <div key={c.semilla} className="portada__caja thumb">
                <TapaJuego semilla={c.semilla} materias={c.materias} />
              </div>
            ))}
          </div>
        </section>

        <div className="contenedor contenedor--ancho portada__pista">
          <PistaTablero />
        </div>

        <section
          id="quienes-somos"
          className="contenedor contenedor--ancho portada__seccion portada__nosotros"
          aria-labelledby="nosotros-titulo"
        >
          <div className="portada__nosotros-texto">
            <h2 id="nosotros-titulo">Quiénes somos</h2>
            <p>
              Acalud es el proyecto final de un equipo de estudiantes de la Escuela Da Vinci. Juntamos en un mismo lugar
              juegos de mesa educativos, editoriales argentinas y la ludoteca de cada escuela.
            </p>
          </div>
          <dl className="portada__nosotros-lista">
            {NOSOTROS.map((n) => (
              <div key={n.termino}>
                <dt>{n.termino}</dt>
                <dd>{n.definicion}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="servicios" className="portada__escuelas" aria-labelledby="servicios-titulo">
          <div className="contenedor contenedor--ancho">
            <h2 id="servicios-titulo">Servicios</h2>
            {SERVICIOS.map((g) => (
              <div key={g.grupo} className="portada__grupo">
                <h3>{g.grupo}</h3>
                <ul className="portada__beneficios">
                  {g.items.map(({ Icono, titulo, texto, href, accion }) => (
                    <li key={titulo}>
                      <span className="portada__icono">
                        <Icono size={26} />
                      </span>
                      <h4>{titulo}</h4>
                      <p>{texto}</p>
                      <Link className="portada__enlace" href={href}>
                        {accion}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section className="contenedor contenedor--ancho portada__seccion" aria-labelledby="destacados-titulo">
          <div className="portada__cabecera">
            <h2 id="destacados-titulo">Juegos destacados</h2>
            <Link href="/catalogo">Ver todo el catálogo</Link>
          </div>
          <JuegosDestacados />
        </section>

        <section
          id="caracteristicas"
          className="contenedor contenedor--ancho portada__seccion portada__caracteristicas"
          aria-labelledby="caracteristicas-titulo"
        >
          <h2 id="caracteristicas-titulo">Características</h2>
          <dl className="portada__ficha">
            {CARACTERISTICAS.map((c) => (
              <div key={c.nombre}>
                <dt>{c.nombre}</dt>
                <dd>{c.valor}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section
          id="contacto"
          className="contenedor contenedor--ancho portada__seccion portada__contacto"
          aria-labelledby="contacto-titulo"
        >
          <div className="contacto__datos">
            <h2 id="contacto-titulo">Contacto</h2>
            <p>¿Tenés una consulta, una escuela que quiere sumarse o una editorial? Escribinos y te respondemos por correo.</p>
            <ul className="contacto__lista">
              <li>
                <IconoCorreo size={22} />
                <a href={`mailto:${CORREO_CONTACTO}`}>{CORREO_CONTACTO}</a>
              </li>
              <li>
                <IconoTelefono size={22} />
                <a href={TELEFONO_CONTACTO.enlace}>{TELEFONO_CONTACTO.visible}</a>
              </li>
              <li>
                <IconoReloj size={22} />
                <span>{HORARIO_ATENCION}</span>
              </li>
            </ul>
          </div>
          <FormularioContacto />
        </section>
      </main>
    </>
  );
}
