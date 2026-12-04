'use client';

/**
 * CU-26 paso 4 · "Selector visual de 1 a 5 estrellas" (RNF-01: controles táctiles grandes).
 * MWG forms: 2–5 opciones excluyentes → radios nativos visibles dentro de fieldset/legend. El radio
 * queda en el árbol de accesibilidad (visualmente oculto) y la estrella es su <label>, así el foco,
 * las flechas del teclado y el lector de pantalla funcionan como en cualquier grupo de radios.
 */
export function Estrellas({
  id,
  leyenda,
  valor,
  onChange,
  error,
}: {
  id: string;
  leyenda: string;
  valor: number | null;
  onChange: (n: number) => void;
  error?: string | undefined;
}) {
  const idError = error ? `${id}-error` : undefined;
  return (
    <fieldset id={id} tabIndex={-1} className={error ? 'estrellas estrellas--error' : 'estrellas'} aria-describedby={idError}>
      <legend className="grupo-opciones__leyenda">
        {leyenda}
        <span aria-hidden="true"> *</span>
      </legend>
      <div className="estrellas__fila">
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className="estrellas__opcion">
            <input
              className="visually-hidden"
              type="radio"
              id={`${id}-${n}`}
              name={id}
              value={n}
              checked={valor === n}
              onChange={() => onChange(n)}
              required={n === 1 ? true : undefined}
            />
            {/* El estado se distingue por la forma (★/☆), no solo por el color (WCAG 1.4.11). */}
            <label htmlFor={`${id}-${n}`}>
              <span aria-hidden="true">{valor !== null && n <= valor ? '★' : '☆'}</span>
              <span className="visually-hidden">
                {n} de 5
              </span>
            </label>
          </span>
        ))}
      </div>
      {error ? (
        <span className="campo__error" id={idError}>
          {error}
        </span>
      ) : null}
    </fieldset>
  );
}
