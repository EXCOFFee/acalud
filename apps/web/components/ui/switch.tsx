'use client';

import { useEffect } from 'react';

/**
 * Interruptor on/off (Modern Web Guidance: switch). Checkbox nativo con el atributo `switch`:
 * conserva teclado, formulario y semántica. Solo Safari lo soporta hoy; en el resto se carga
 * `input-switch-polyfill` SOLO si hace falta (y si no carga, queda un checkbox común, igual de usable).
 */
export function Interruptor({
  id,
  etiqueta,
  marcado,
  onCambiar,
}: {
  id: string;
  etiqueta: string;
  marcado: boolean;
  onCambiar: (marcado: boolean) => void;
}) {
  useEffect(() => {
    if (!('switch' in HTMLInputElement.prototype)) void import('input-switch-polyfill').catch(() => undefined);
  }, []);

  return (
    <div className="interruptor">
      <input
        id={id}
        type="checkbox"
        // El atributo `switch` todavía no está en los tipos de React.
        {...({ switch: '' } as Record<string, string>)}
        checked={marcado}
        onChange={(e) => onCambiar(e.target.checked)}
      />
      <label htmlFor={id}>{etiqueta}</label>
    </div>
  );
}
