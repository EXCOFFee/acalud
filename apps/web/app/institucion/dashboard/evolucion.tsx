'use client';

import { useId } from 'react';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const etiquetaMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(2, 4)}`;

/**
 * CU-28 sección 3 · Evolución mensual de sesiones y préstamos (dataviz: un solo eje porque ambas
 * series son conteos; líneas de 2px, marcadores de 8px, leyenda + etiqueta directa al final de
 * cada línea, tooltip nativo por punto y la misma información en una tabla).
 */
export function Evolucion({ datos }: { datos: { mes: string; sesiones: number; prestamos: number }[] }) {
  const id = useId();
  const series = [
    { clave: 'sesiones' as const, nombre: 'Sesiones', color: 'var(--serie-1)' },
    { clave: 'prestamos' as const, nombre: 'Préstamos', color: 'var(--serie-2)' },
  ];
  const ancho = 560;
  const alto = 180;
  const margen = { izq: 32, der: 78, arriba: 12, abajo: 26 };
  const maximo = Math.max(1, ...datos.flatMap((d) => [d.sesiones, d.prestamos]));
  // Escala "redonda" para la grilla: 4 divisiones enteras.
  const tope = Math.max(4, Math.ceil(maximo / 4) * 4);
  const ix = (i: number) => margen.izq + (datos.length > 1 ? (i * (ancho - margen.izq - margen.der)) / (datos.length - 1) : (ancho - margen.izq - margen.der) / 2);
  const iy = (v: number) => margen.arriba + (alto - margen.arriba - margen.abajo) * (1 - v / tope);
  const marcas = [0, tope / 4, tope / 2, (3 * tope) / 4, tope];
  const cadaN = Math.ceil(datos.length / 8); // como máximo ~8 etiquetas de mes
  // Etiquetas directas al final: si quedan a menos de 12px, se separan para no pisarse.
  const ultimo = datos.at(-1);
  const yEtiqueta = { sesiones: ultimo ? iy(ultimo.sesiones) + 4 : 0, prestamos: ultimo ? iy(ultimo.prestamos) + 4 : 0 };
  if (Math.abs(yEtiqueta.sesiones - yEtiqueta.prestamos) < 12) {
    const medio = (yEtiqueta.sesiones + yEtiqueta.prestamos) / 2;
    const arriba = ultimo && ultimo.sesiones >= ultimo.prestamos ? 'sesiones' : 'prestamos';
    yEtiqueta[arriba] = medio - 6;
    yEtiqueta[arriba === 'sesiones' ? 'prestamos' : 'sesiones'] = medio + 7;
  }

  return (
    <figure className="grafico" aria-labelledby={`${id}-t`}>
      <figcaption id={`${id}-t`} className="grafico__titulo">
        Evolución mensual de sesiones y préstamos
      </figcaption>
      <ul className="grafico__leyenda" aria-hidden="true">
        {series.map((s) => (
          <li key={s.clave}>
            <span className="grafico__muestra" style={{ background: s.color }} /> {s.nombre}
          </li>
        ))}
      </ul>
      <svg viewBox={`0 0 ${ancho} ${alto}`} className="grafico__svg" role="img" aria-label="Gráfico de líneas; los datos están en la tabla siguiente.">
        {marcas.map((m) => (
          <g key={m}>
            <line x1={margen.izq} x2={ancho - margen.der} y1={iy(m)} y2={iy(m)} className="grafico__grilla" />
            <text x={margen.izq - 6} y={iy(m) + 3} textAnchor="end" className="grafico__eje">
              {m}
            </text>
          </g>
        ))}
        {datos.map((d, i) =>
          i % cadaN === 0 || i === datos.length - 1 ? (
            <text key={d.mes} x={ix(i)} y={alto - 8} textAnchor="middle" className="grafico__eje">
              {etiquetaMes(d.mes)}
            </text>
          ) : null,
        )}
        {series.map((s) => {
          return (
            <g key={s.clave}>
              <polyline points={datos.map((d, i) => `${ix(i)},${iy(d[s.clave])}`).join(' ')} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
              {datos.map((d, i) => (
                <circle key={d.mes} cx={ix(i)} cy={iy(d[s.clave])} r={4} fill={s.color} stroke="var(--superficie)" strokeWidth={2}>
                  <title>{`${s.nombre} · ${etiquetaMes(d.mes)}: ${d[s.clave]}`}</title>
                </circle>
              ))}
              {ultimo ? (
                <text x={ix(datos.length - 1) + 8} y={yEtiqueta[s.clave]} className="grafico__etiqueta">
                  {s.nombre} {ultimo[s.clave]}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <details className="grafico__tabla">
        <summary>Ver los datos en una tabla</summary>
        <table className="tabla">
          <caption className="visually-hidden">Sesiones y préstamos por mes</caption>
          <thead>
            <tr>
              <th scope="col">Mes</th>
              <th scope="col">Sesiones</th>
              <th scope="col">Préstamos</th>
            </tr>
          </thead>
          <tbody>
            {datos.map((d) => (
              <tr key={d.mes}>
                <th scope="row">{etiquetaMes(d.mes)}</th>
                <td>{d.sesiones}</td>
                <td>{d.prestamos}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
