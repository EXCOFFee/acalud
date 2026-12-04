'use client';

import { BarraHorizontal } from '@/components/graficos';
import type { DashboardPi } from '@/lib/api';

type Indicador = DashboardPi['indicadores'][number];
const pct = (n: number, total: number) => (total === 0 ? 0 : Math.round((n / total) * 100));

/** A4: en qué versiones estuvo el campo y sobre cuántas sesiones se calcula. */
function Muestra({ i }: { i: Indicador }) {
  return (
    <p className="campo__ayuda" style={{ margin: '0 0 0.5rem' }}>
      n = {i.n} {i.n === 1 ? 'sesión' : 'sesiones'} · {i.versiones.length === 1 ? `versión v${i.versiones[0]}` : `versiones ${i.versiones.map((v) => `v${v}`).join(', ')}`}
    </p>
  );
}

/** CU-28 sección 4 · Cada indicador según su tipo (escala, opciones, Sí/No o textos). */
export function IndicadoresPi({ indicadores }: { indicadores: Indicador[] }) {
  if (indicadores.length === 0) {
    return <p className="campo__ayuda">Las sesiones del período se cargaron con el núcleo fijo solamente: no hay preguntas propias del PI para mostrar.</p>;
  }
  return (
    <div className="indicadores-pi">
      {indicadores.map((i) => (
        <article key={`${i.clave}-${i.tipo}-${i.versiones.join('.')}`} className="tarjeta">
          <h3 style={{ fontSize: '1rem', margin: '0 0 0.2rem' }}>{i.etiqueta}</h3>
          <Muestra i={i} />
          {i.n === 0 ? (
            <p className="campo__ayuda">Sin respuestas en el período.</p>
          ) : i.tipo === 'short_text' ? (
            <ul className="observaciones-pi">
              {i.textos.map((t, k) => (
                <li key={k}>
                  <span className="campo__ayuda">{`${t.fecha.slice(8, 10)}/${t.fecha.slice(5, 7)}`}</span> {t.texto}
                </li>
              ))}
            </ul>
          ) : (
            <>
              {i.tipo === 'scale_1_5' && i.promedio !== null ? (
                <p style={{ margin: '0 0 0.5rem', fontSize: '1.3rem', fontWeight: 700 }}>
                  {i.promedio.toLocaleString('es-AR')} <span className="campo__ayuda" style={{ fontSize: '0.9rem' }}>promedio sobre 5</span>
                </p>
              ) : null}
              <ul style={{ padding: 0, margin: 0, display: 'grid', gap: '0.4rem' }}>
                {i.distribucion.map((d) => {
                  // Opción múltiple: cada sesión puede marcar varias, el % es sobre las sesiones (n).
                  const base = i.tipo === 'multi_choice' || i.tipo === 'single_choice' || i.tipo === 'boolean' ? i.n : i.distribucion.reduce((a, b) => a + b.cantidad, 0);
                  return (
                    <BarraHorizontal
                      key={d.valor}
                      etiqueta={i.tipo === 'scale_1_5' ? `${d.valor} de 5` : d.valor}
                      valor={d.cantidad}
                      maximo={Math.max(1, ...i.distribucion.map((x) => x.cantidad))}
                      sufijo={` (${pct(d.cantidad, base)}%)`}
                    />
                  );
                })}
              </ul>
            </>
          )}
        </article>
      ))}
    </div>
  );
}
