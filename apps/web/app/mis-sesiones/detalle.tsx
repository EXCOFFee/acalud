'use client';

import { useEffect, useState } from 'react';
import { Alerta, Dato, Dialogo, EstadoCarga, Insignia } from '@/components/ui';
import { ApiError, type DetalleMiSesion, type ValorRespuestaPi } from '@/lib/api';
import { fechaHora } from '@/lib/cotizaciones';

export const fechaDia = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Puntaje 1–5 legible por forma (★/☆) y con texto para lectores de pantalla. */
export function Puntaje({ n }: { n: number }) {
  return (
    <span className="puntaje">
      <span aria-hidden="true">{'★'.repeat(n) + '☆'.repeat(5 - n)}</span>
      <span className="visually-hidden">{n} de 5</span>
    </span>
  );
}

/** Paso 7, bloque 2: cada respuesta formateada según su tipo; null = "Sin respuesta". */
function Respuesta({ tipo, valor }: { tipo: DetalleMiSesion['respuestas'][number]['tipo']; valor: ValorRespuestaPi }) {
  if (valor === null || (Array.isArray(valor) && valor.length === 0)) return <span className="campo__ayuda">Sin respuesta</span>;
  if (tipo === 'scale_1_5' && typeof valor === 'number') return <Puntaje n={valor} />;
  if (tipo === 'boolean') return <>{valor === true ? 'Sí' : 'No'}</>;
  if (Array.isArray(valor)) {
    return (
      <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '0.3rem' }}>
        {valor.map((v) => (
          <Insignia key={v} variante="neutra">
            {v}
          </Insignia>
        ))}
      </span>
    );
  }
  return <>{String(valor)}</>;
}

const CONDICION = { intact: 'íntegro', incomplete: 'incompleto', damaged: 'dañado' } as const;

/** CU-27 pasos 5–8 · Detalle de una sesión propia (solo lectura, RN-27.2). */
/** También lo usa el Dashboard del PI (CU-28 sección 5) con su propio `cargar`. */
export function DetalleSesion({
  sesionId,
  cargar,
  onCerrar,
  alExpirar,
}: {
  sesionId: string | null;
  cargar: (sesionId: string) => Promise<DetalleMiSesion>;
  onCerrar: () => void;
  alExpirar: (e: unknown) => boolean;
}) {
  const [d, setD] = useState<DetalleMiSesion | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sesionId) return;
    setD(null);
    setError(null);
    cargar(sesionId)
      .then(setD)
      .catch((err: unknown) => {
        if (alExpirar(err)) return;
        setError(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos cargar la sesión.') : 'No pudimos cargar la sesión.'); // A1 / A6
      });
  }, [cargar, sesionId, alExpirar]);

  return (
    <Dialogo abierto={sesionId !== null} onCerrar={onCerrar} titulo="Detalle de la sesión" ancho="ancho">
      {error ? <Alerta tipo="error">{error}</Alerta> : null}
      {!error && !d ? <EstadoCarga>Cargando…</EstadoCarga> : null}
      {d ? (
        <>
          <section aria-labelledby="t-det-nucleo">
            <h3 id="t-det-nucleo" style={{ fontSize: '1.05rem', margin: '0 0 0.6rem' }}>
              {d.titulo}
            </h3>
            <div className="grilla-datos">
              <Dato etiqueta="Fecha de la sesión">{fechaDia(d.fecha)}</Dato>
              <Dato etiqueta="Curso / División">{d.curso}</Dato>
              <Dato etiqueta="Alumnos (aprox.)">{d.alumnos}</Dato>
              <Dato etiqueta="Duración">{d.duracion} min</Dato>
              <Dato etiqueta="Satisfacción general">
                <Puntaje n={d.satisfaccion} />
              </Dato>
              <Dato etiqueta="Préstamo">
                <span translate="no">{d.prestamo.codigo}</span> · retirado {fechaHora(d.prestamo.desde)} ·{' '}
                {d.prestamo.devuelto_en
                  ? `devuelto ${fechaHora(d.prestamo.devuelto_en)}${d.prestamo.condicion_devolucion ? ` (${CONDICION[d.prestamo.condicion_devolucion]})` : ''}`
                  : 'en uso'}
              </Dato>
            </div>
          </section>
          <section aria-labelledby="t-det-pi" style={{ marginTop: '1rem' }}>
            {/* RN-05: la versión con la que se cargó. */}
            <h3 id="t-det-pi" style={{ fontSize: '1.05rem', margin: '0 0 0.6rem' }}>
              {d.plantilla.titulo} — v{d.plantilla.version}
            </h3>
            {d.respuestas.length === 0 ? (
              <p className="campo__ayuda">Esta versión del cuestionario releva solo el núcleo fijo.</p>
            ) : (
              <dl className="respuestas-pi">
                {d.respuestas.map((r, i) => (
                  <div key={`${r.etiqueta}-${i}`}>
                    <dt>{r.etiqueta}</dt>
                    <dd>
                      <Respuesta tipo={r.tipo} valor={r.valor} />
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        </>
      ) : null}
    </Dialogo>
  );
}
