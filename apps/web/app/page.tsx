import Link from 'next/link';
import { PistaTablero } from '@/components/pista-tablero';
import { SiteNav } from '@/components/site-nav';
import { IrA } from '@/components/guarda-movil';
import { JuegosDestacados } from '@/components/juegos-destacados';
import { TapaJuego } from '@/components/tapa-juego';
import { IconoEscanear, IconoEscuela, IconoGraficoLinea } from '@/components/ui';
import { ES_MOVIL, INICIO_MOVIL } from '@/lib/plataforma';

/** V131: tres cajas de muestra para el collage del hero (decorativo; las materias son las del catálogo). */
const COLLAGE = [
  { semilla: 'portada-mate', materias: ['Matemática'] },
  { semilla: 'portada-lengua', materias: ['Lengua'] },
  { semilla: 'portada-progra', materias: ['Programación'] },
];

/** V131: lo que una escuela tiene en Acalud, con funciones que existen (CU-16/22, CU-26 y la APK). */
const ESCUELAS = [
  {
    Icono: IconoEscuela,
    titulo: 'Una ludoteca propia',
    texto: 'Registrás la institución y armás su ludoteca con los juegos que tienen en la escuela.',
  },
  {
    Icono: IconoGraficoLinea,
    titulo: 'Sesiones que se miden',
    texto: 'Cada docente carga las sesiones jugadas y la escuela ve el reporte pedagógico.',
  },
  {
    Icono: IconoEscanear,
    titulo: 'La app con escáner',
    texto: 'En Android, el préstamo y la devolución de cada caja se hacen escaneando su etiqueta.',
  },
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

        <section className="contenedor contenedor--ancho portada__seccion" aria-labelledby="destacados-titulo">
          <div className="portada__cabecera">
            <h2 id="destacados-titulo">Juegos destacados</h2>
            <Link href="/catalogo">Ver todo el catálogo</Link>
          </div>
          <JuegosDestacados />
        </section>

        <section className="portada__escuelas" aria-labelledby="escuelas-titulo">
          <div className="contenedor contenedor--ancho">
            <h2 id="escuelas-titulo">Para escuelas: una ludoteca que se mide</h2>
            <ul className="portada__beneficios">
              {ESCUELAS.map(({ Icono, titulo, texto }) => (
                <li key={titulo}>
                  <span className="portada__icono">
                    <Icono size={26} />
                  </span>
                  <h3>{titulo}</h3>
                  <p>{texto}</p>
                </li>
              ))}
            </ul>
            <Link className="boton boton--fantasma" href="/institucion/registrar">
              Registrar mi institución
            </Link>
          </div>
        </section>
      </main>
    </>
  );
}
