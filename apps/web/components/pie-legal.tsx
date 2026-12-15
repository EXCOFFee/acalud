import Link from 'next/link';
import { LogoAcalud } from '@/components/marca';
import { ES_MOVIL } from '@/lib/plataforma';

/**
 * Pie global: enlaces a los textos legales, visibles en todas las pantallas. V131: en la web suma la
 * marca y los enlaces del sitio; la APK (ADR-006) no tiene tienda, así que ahí quedan solo los legales.
 */
export function PieLegal() {
  return (
    <footer className="pie-legal">
      {ES_MOVIL ? null : (
        <div className="pie-legal__sitio">
          <Link className="marca" href="/">
            <LogoAcalud />
            Acalud
          </Link>
          <nav aria-label="Sitio">
            <Link href="/catalogo">Catálogo</Link>
            <Link href="/editoriales">Editoriales</Link>
            <Link href="/institucion/registrar">Para escuelas</Link>
            <Link href="/registro">Crear cuenta</Link>
          </nav>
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
