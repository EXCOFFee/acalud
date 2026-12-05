'use client';

/**
 * Gráficos hechos a mano con SVG/CSS nativo, sin librería de charting (criterio del proyecto).
 * Barras horizontales de una sola serie: Dashboard del PI (CU-28), sus indicadores y la flota.
 */

export function BarraHorizontal({
  etiqueta,
  valor,
  maximo,
  sufijo = '',
  texto,
  onClick,
}: {
  etiqueta: string;
  valor: number;
  maximo: number;
  sufijo?: string;
  /** Valor ya formateado (p. ej. moneda); si falta, se muestra `valor` + `sufijo`. */
  texto?: string | undefined;
  onClick?: () => void;
}) {
  const porcentaje = maximo > 0 ? Math.max(4, Math.round((valor / maximo) * 100)) : 0;
  const barra = (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: '0.2rem' }}>
        <span>{etiqueta}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
          {texto ?? (
            <>
              {valor}
              {sufijo}
            </>
          )}
        </span>
      </div>
      <div style={{ background: 'var(--superficie-2)', borderRadius: '999px', height: '0.6rem', overflow: 'hidden' }}>
        <div style={{ width: `${porcentaje}%`, height: '100%', background: 'var(--marca)', borderRadius: '999px' }} />
      </div>
    </>
  );
  return (
    <li style={{ listStyle: 'none' }}>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          style={{ all: 'unset', display: 'block', width: '100%', cursor: 'pointer', minHeight: '2.75rem' }}
          aria-label={`Ver detalle de ${etiqueta}`}
        >
          {barra}
        </button>
      ) : (
        barra
      )}
    </li>
  );
}
