import type { ReactNode } from 'react';

/**
 * Por defecto la alerta es su propia región viva (`alert` o `status`). Con `vivo={false}` no lleva rol:
 * es para cuando ya está dentro de una región viva que existe desde antes, así no se anuncia dos veces.
 */
export function Alerta({ tipo, children, vivo = true }: { tipo: 'error' | 'ok' | 'aviso'; children: ReactNode; vivo?: boolean }) {
  return (
    <div className={`alerta alerta--${tipo}`} role={vivo ? (tipo === 'error' ? 'alert' : 'status') : undefined}>
      {children}
    </div>
  );
}
