import type { ReactNode } from 'react';
import { Inter, Plus_Jakarta_Sans } from 'next/font/google';
import { BarraInferior } from '@/components/barra-inferior';
import { GuardaMovil } from '@/components/guarda-movil';
import { PieLegal } from '@/components/pie-legal';
import { ES_MOVIL } from '@/lib/plataforma';
import { ToastProvider } from '@/components/ui/toast';
import './globals.css';

// Identidad v2 (decisión 4, DESIGN.md de los mockups): Plus Jakarta Sans para títulos e Inter para
// el cuerpo y las cifras. Self-hosted por next/font → funcionan offline en la APK (Capacitor).
const display = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--fuente-display',
  display: 'swap',
});
const body = Inter({
  subsets: ['latin'],
  variable: '--fuente-body',
  display: 'swap',
});

export const metadata = {
  title: 'Acalud — juegos educativos que se miden en el aula',
  description: 'Plataforma de juegos educativos para docentes e instituciones.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-AR" className={`${display.variable} ${body.variable}`}>
      <head>
        <script
          /* eslint-disable-next-line no-restricted-syntax */
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var theme = localStorage.getItem('acalud-tema');
                if (theme === 'dark' || theme === 'light') {
                  document.documentElement.setAttribute('data-theme', theme);
                } else {
                  var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                  document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
                }
              } catch (e) {}
            `,
          }}
        />
      </head>
      <body>
        {/* WCAG 2.4.1 · primer elemento del documento; aparece al recibir foco con Tab. V157: vive acá y no
            dentro de cada página porque Next, al navegar, enfoca el primer nodo de la página nueva: si ese
            nodo era este enlace, quedaba enfocado y a la vista tras una redirección. */}
        <a className="saltar-contenido" href="#contenido">
          Saltar al contenido
        </a>
        <ToastProvider>
          {ES_MOVIL ? <GuardaMovil /> : null}
          {children}
          <PieLegal />
          {ES_MOVIL ? <BarraInferior /> : null}
        </ToastProvider>
      </body>
    </html>
  );
}
