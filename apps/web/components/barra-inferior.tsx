'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { IconoDado, IconoEscanear, IconoInicio, IconoNotas } from '@/components/ui';
import { conEscuela, escuelaRecordada, EVENTO_ESCUELA } from '@/lib/escuela-activa';
import { INICIO_MOVIL } from '@/lib/plataforma';
import { normalizarRuta } from '@/lib/rutas-movil.mjs';

/** Pantalla del escáner (RFM-04): la construye la unidad 8; hasta entonces el guarda vuelve al inicio. */
export const RUTA_ESCANER = '/app/escanear';

interface Destino {
  ruta: string;
  etiqueta: string;
  icono: ReactNode;
  /** Rutas que cuentan como "esta sección" para marcarla activa. */
  activaEn: (ruta: string) => boolean;
}

const DESTINOS: readonly Destino[] = [
  { ruta: INICIO_MOVIL, etiqueta: 'Inicio', icono: <IconoInicio />, activaEn: (r) => r === INICIO_MOVIL },
  { ruta: RUTA_ESCANER, etiqueta: 'Escanear', icono: <IconoEscanear />, activaEn: (r) => r === RUTA_ESCANER },
  { ruta: '/institucion/ludoteca', etiqueta: 'Ludoteca', icono: <IconoDado />, activaEn: (r) => r.startsWith('/institucion/ludoteca') },
  { ruta: '/mis-sesiones', etiqueta: 'Sesiones', icono: <IconoNotas />, activaEn: (r) => r === '/mis-sesiones' },
];

/** Solo con sesión iniciada: el login, la recuperación y las páginas legales no la muestran. */
const CON_BARRA = (r: string): boolean => r === INICIO_MOVIL || r.startsWith('/app/') || DESTINOS.some((d) => d.activaEn(r)) || r === '/invitaciones';

/**
 * RFM-01 (V101) · Barra de navegación inferior de la APK: los cuatro destinos del Módulo B al
 * alcance del pulgar (uso con una mano). Solo existe en el build móvil; en la web no se monta.
 */
export function BarraInferior() {
  const ruta = normalizarRuta(usePathname());
  const [escuela, setEscuela] = useState<string | null>(null);

  useEffect(() => {
    const leer = (): void => setEscuela(escuelaRecordada());
    leer();
    window.addEventListener(EVENTO_ESCUELA, leer);
    return () => window.removeEventListener(EVENTO_ESCUELA, leer);
  }, [ruta]);

  if (!CON_BARRA(ruta)) return null;

  return (
    <nav className="barra-inferior" aria-label="Secciones de la app">
      <ul className="barra-inferior__lista">
        {DESTINOS.map((d) => {
          const actual = d.activaEn(ruta);
          return (
            <li key={d.ruta}>
              <Link
                className="barra-inferior__enlace"
                href={d.ruta === INICIO_MOVIL ? d.ruta : conEscuela(d.ruta, escuela)}
                aria-current={actual ? 'page' : undefined}
              >
                {d.icono}
                <span>{d.etiqueta}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
