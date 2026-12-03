'use client';

/**
 * Grupo de opciones nativas (radio = una sola, checkbox = varias) dentro de fieldset/legend.
 * Modern Web Guidance (forms): 2–5 opciones excluyentes → radios visibles; selección múltiple →
 * checkboxes; label inmediatamente DESPUÉS del input; legend como primer hijo del fieldset;
 * error enlazado con aria-describedby y marcado sin depender solo del color.
 */
export interface OpcionGrupo {
  valor: string;
  etiqueta: string;
}

interface GrupoOpcionesProps {
  /** Prefijo de ids y `name` de los inputs. */
  id: string;
  leyenda: string;
  tipo: 'radio' | 'checkbox';
  opciones: OpcionGrupo[];
  /** Valores marcados (en radio, 0 o 1). */
  valores: string[];
  onChange: (valores: string[]) => void;
  requerido?: boolean;
  ayuda?: string | undefined;
  error?: string | undefined;
}

export function GrupoOpciones({
  id,
  leyenda,
  tipo,
  opciones,
  valores,
  onChange,
  requerido = false,
  ayuda,
  error,
}: GrupoOpcionesProps) {
  const idAyuda = ayuda ? `${id}-ayuda` : undefined;
  const idError = error ? `${id}-error` : undefined;
  const descrito = [idAyuda, idError].filter(Boolean).join(' ') || undefined;

  function alternar(valor: string, marcado: boolean): void {
    if (tipo === 'radio') {
      onChange([valor]);
      return;
    }
    onChange(marcado ? [...valores, valor] : valores.filter((v) => v !== valor));
  }

  return (
    <fieldset
      // aria-invalid NO va en el fieldset (rol "group" no lo admite, axe: aria-allowed-attr): el
      // error se anuncia por aria-describedby y se marca visualmente con la clase modificadora.
      // El fieldset tampoco admite `required`: en radio lo lleva el primer input (validación
      // nativa); en checkbox "al menos uno" lo valida el formulario y se anuncia con el error.
      className={error ? 'grupo-opciones grupo-opciones--error' : 'grupo-opciones'}
      id={id}
      tabIndex={-1}
      aria-describedby={descrito}
    >
      <legend className="grupo-opciones__leyenda">
        {leyenda}
        {requerido ? <span aria-hidden="true"> *</span> : null}
      </legend>
      {ayuda ? (
        <span className="campo__ayuda" id={idAyuda}>
          {ayuda}
        </span>
      ) : null}
      <div className="grupo-opciones__lista">
        {opciones.map((o, i) => {
          const idOpcion = `${id}-${i}`;
          return (
            <div className="grupo-opciones__opcion" key={o.valor}>
              <input
                type={tipo}
                id={idOpcion}
                name={id}
                value={o.valor}
                checked={valores.includes(o.valor)}
                onChange={(e) => alternar(o.valor, e.target.checked)}
                required={tipo === 'radio' && requerido && i === 0 ? true : undefined}
              />
              <label htmlFor={idOpcion}>{o.etiqueta}</label>
            </div>
          );
        })}
      </div>
      {error ? (
        <span className="campo__error" id={idError}>
          {error}
        </span>
      ) : null}
    </fieldset>
  );
}
