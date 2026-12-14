/**
 * V127 · Tapa ilustrada de un juego sin foto propia: el color y el dibujo salen de su materia y la
 * pista de tablero de la base marca una casilla distinta para cada juego. Es determinística (el
 * mismo juego dibuja siempre la misma tapa), decorativa (`aria-hidden`: el nombre ya está en el
 * título) y no pide nada a la red, así que también sirve en la APK sin conexión.
 *
 * Los colores llevan el dibujo blanco con contraste de 4,5:1 o más; son iguales en los dos temas,
 * como una caja impresa.
 */

import type { ReactNode } from 'react';

const BLANCO = '#fff';

type Motivo = 'fracciones' | 'letras' | 'hoja' | 'brujula' | 'robot' | 'formas' | 'notas' | 'globos' | 'pelota' | 'dado';

const MATERIAS: Record<string, { fondo: string; motivo: Motivo }> = {
  'Matemática': { fondo: '#7a00ad', motivo: 'fracciones' },
  'Lengua': { fondo: '#4338ca', motivo: 'letras' },
  'Ciencias Naturales': { fondo: '#166c3b', motivo: 'hoja' },
  'Ciencias Sociales': { fondo: '#97520a', motivo: 'brujula' },
  'Programación': { fondo: '#1d4ed8', motivo: 'robot' },
  'Arte': { fondo: '#a3218f', motivo: 'formas' },
  'Música': { fondo: '#0f6e66', motivo: 'notas' },
  'Inglés': { fondo: '#b4232a', motivo: 'globos' },
  'Educación Física': { fondo: '#b8430c', motivo: 'pelota' },
};
const GENERICA = { fondo: '#670092', motivo: 'dado' as Motivo };

/** Elige el estilo por la primera materia conocida del juego; si no hay, la tapa genérica (un dado). */
export function estiloTapa(materias: readonly string[] | undefined): { fondo: string; motivo: Motivo } {
  for (const m of materias ?? []) {
    const e = MATERIAS[m];
    if (e) return e;
  }
  return GENERICA;
}

function hash(texto: string): number {
  let h = 0;
  for (let i = 0; i < texto.length; i++) h = (h * 31 + texto.charCodeAt(i)) >>> 0;
  return h;
}

// Cada dibujo vive en una caja de 0 a 100. `currentColor` es el color de fondo de la tapa (detalles calados).
const FLECHAS = 'M14 84 h14 m-6 -6 l6 6 l-6 6 M40 84 h14 m-6 -6 l6 6 l-6 6 M66 84 h14 m-6 -6 l6 6 l-6 6';
const LETRAS = [
  ['A', 4, 30, -8],
  ['b', 36, 18, 4],
  ['c', 66, 34, -3],
] as const;

const DIBUJOS: Record<Motivo, ReactNode> = {
  fracciones: (
    <>
      <circle cx="50" cy="50" r="38" fill="none" stroke={BLANCO} strokeWidth="5" />
      <path d="M50 50 L50 12 A38 38 0 0 1 88 50 Z" fill={BLANCO} />
      <path d="M50 50 L88 50 A38 38 0 0 1 50 88 Z" fill={BLANCO} opacity=".45" />
      <line x1="50" y1="12" x2="50" y2="88" stroke={BLANCO} strokeWidth="5" />
      <line x1="12" y1="50" x2="88" y2="50" stroke={BLANCO} strokeWidth="5" />
    </>
  ),
  letras: (
    <>
      {LETRAS.map(([l, x, y, r]) => (
        <g key={l} transform={`rotate(${r} ${x + 15} ${y + 15})`}>
          <rect x={x} y={y} width="30" height="30" rx="6" fill={BLANCO} />
          <text x={x + 15} y={y + 23} textAnchor="middle" fontFamily="Plus Jakarta Sans, system-ui, sans-serif" fontWeight="800" fontSize="22" fill="currentColor">
            {l}
          </text>
        </g>
      ))}
      <path d="M10 78 H90" stroke={BLANCO} strokeWidth="5" strokeLinecap="round" strokeDasharray="1 11" />
    </>
  ),
  hoja: (
    <>
      <path d="M18 82 C18 40 46 16 86 14 C84 56 60 82 18 82 Z" fill={BLANCO} />
      <path d="M22 78 C40 60 56 44 74 28" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <path d="M78 58 C78 58 66 72 66 80 a12 12 0 0 0 24 0 C90 72 78 58 78 58 Z" fill={BLANCO} opacity=".55" />
    </>
  ),
  brujula: (
    <>
      <circle cx="46" cy="54" r="34" fill="none" stroke={BLANCO} strokeWidth="5" />
      <path d="M46 26 L54 54 L46 82 L38 54 Z" fill={BLANCO} />
      <path d="M46 54 L54 54 L46 82 Z" fill="currentColor" opacity=".35" />
      <path d="M80 8 a12 12 0 0 1 12 12 c0 9 -12 22 -12 22 s-12 -13 -12 -22 a12 12 0 0 1 12 -12 Z" fill={BLANCO} opacity=".6" />
      <circle cx="80" cy="20" r="4" fill="currentColor" />
    </>
  ),
  robot: (
    <>
      <rect x="24" y="26" width="52" height="42" rx="10" fill={BLANCO} />
      <circle cx="40" cy="45" r="6" fill="currentColor" />
      <circle cx="60" cy="45" r="6" fill="currentColor" />
      <rect x="40" y="56" width="20" height="4" rx="2" fill="currentColor" />
      <line x1="50" y1="26" x2="50" y2="14" stroke={BLANCO} strokeWidth="5" />
      <circle cx="50" cy="12" r="5" fill={BLANCO} />
      <path d={FLECHAS} fill="none" stroke={BLANCO} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" opacity=".7" />
    </>
  ),
  formas: (
    <>
      <circle cx="36" cy="40" r="24" fill={BLANCO} />
      <rect x="46" y="44" width="38" height="38" rx="6" fill={BLANCO} opacity=".55" />
      <path d="M60 10 L86 52 H34 Z" fill="none" stroke={BLANCO} strokeWidth="5" strokeLinejoin="round" />
    </>
  ),
  notas: (
    <>
      <path d="M34 76 V24 L80 14 V64" fill="none" stroke={BLANCO} strokeWidth="6" strokeLinejoin="round" />
      <path d="M34 34 L80 24" stroke={BLANCO} strokeWidth="10" />
      <ellipse cx="25" cy="76" rx="12" ry="9" fill={BLANCO} transform="rotate(-18 25 76)" />
      <ellipse cx="71" cy="66" rx="12" ry="9" fill={BLANCO} transform="rotate(-18 71 66)" />
    </>
  ),
  globos: (
    <>
      <path d="M10 22 a10 10 0 0 1 10 -10 h40 a10 10 0 0 1 10 10 v20 a10 10 0 0 1 -10 10 h-30 l-12 10 v-10 a10 10 0 0 1 -8 -10 Z" fill={BLANCO} />
      <path d="M90 52 a10 10 0 0 0 -10 -10 h-34 a10 10 0 0 0 -10 10 v16 a10 10 0 0 0 10 10 h22 l12 10 v-10 a10 10 0 0 0 10 -10 Z" fill={BLANCO} opacity=".55" />
      <circle cx="28" cy="32" r="3.5" fill="currentColor" />
      <circle cx="40" cy="32" r="3.5" fill="currentColor" />
      <circle cx="52" cy="32" r="3.5" fill="currentColor" />
    </>
  ),
  pelota: (
    <>
      <circle cx="38" cy="46" r="28" fill={BLANCO} />
      <path d="M16 30 C30 38 30 54 16 62 M60 30 C46 38 46 54 60 62" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <path d="M72 86 L80 54 L88 86 Z" fill={BLANCO} opacity=".6" />
      <rect x="68" y="84" width="24" height="5" rx="2" fill={BLANCO} opacity=".6" />
    </>
  ),
  dado: (
    <g transform="rotate(-8 50 50)">
      <rect x="20" y="20" width="60" height="60" rx="12" fill="none" stroke={BLANCO} strokeWidth="5" />
      <g fill={BLANCO}>
        <circle cx="35" cy="35" r="6" />
        <circle cx="65" cy="35" r="6" />
        <circle cx="50" cy="50" r="6" />
        <circle cx="35" cy="65" r="6" />
        <circle cx="65" cy="65" r="6" />
      </g>
    </g>
  ),
};

export function TapaJuego({ semilla, materias, className }: { semilla: string; materias?: readonly string[]; className?: string }) {
  const { fondo, motivo } = estiloTapa(materias);
  const h = hash(semilla);
  const x = 88 + (h % 14); // el dibujo se corre un poco según el juego
  const giro = (h % 13) - 6;
  const casilla = h % 9;

  return (
    <svg
      className={['tapa-juego', className].filter(Boolean).join(' ')}
      viewBox="0 0 160 100"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      style={{ color: fondo }}
    >
      <rect width="160" height="100" fill={fondo} />
      <circle cx={x} cy="44" r="46" fill={BLANCO} opacity=".08" />
      <g fill={BLANCO} opacity=".22">
        <circle cx="14" cy="14" r="3.2" />
        <circle cx="24" cy="14" r="3.2" />
        <circle cx="14" cy="24" r="3.2" />
      </g>
      <g transform={`translate(${x - 40} 3) scale(.8) rotate(${giro} 50 50)`}>
        {DIBUJOS[motivo]}
      </g>
      {Array.from({ length: 9 }, (_, i) => (
        <rect key={i} x={8 + i * 16} y="86" width="12" height="8" rx="3" fill={BLANCO} opacity={i === casilla ? 1 : 0.18} />
      ))}
    </svg>
  );
}
