import Link from 'next/link';

/** Pie global: enlaces a los textos legales, visibles en todas las pantallas. */
export function PieLegal() {
  return (
    <footer className="pie-legal">
      <nav aria-label="Información legal">
        <Link href="/terminos">Términos y Condiciones</Link>
        <Link href="/privacidad">Política de Privacidad</Link>
      </nav>
      <p>Acalud · Proyecto académico, Escuela Da Vinci</p>
    </footer>
  );
}
