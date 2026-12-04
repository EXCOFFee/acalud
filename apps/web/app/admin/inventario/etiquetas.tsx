'use client';

import { useState } from 'react';
import { Boton } from '@/components/ui';

/**
 * CU-31 paso 10 (RNF-01) · "Imprimir / Copiar Listado de Etiquetas (asset_code)" para rotular las
 * cajas. Al imprimir, la hoja de estilos de impresión deja visible solo este listado.
 */
export function ListadoEtiquetas({ codigos }: { codigos: string[] }) {
  const [copiado, setCopiado] = useState<'ok' | 'error' | null>(null);
  if (codigos.length === 0) return null;

  async function copiar(): Promise<void> {
    try {
      await navigator.clipboard.writeText(codigos.join('\n'));
      setCopiado('ok');
    } catch {
      setCopiado('error');
    }
  }

  return (
    <section className="etiquetas" aria-labelledby="t-etiquetas">
      <h3 id="t-etiquetas" style={{ fontSize: '1.05rem', margin: '1rem 0 0.5rem' }}>
        Etiquetas ({codigos.length})
      </h3>
      <ol className="etiquetas__lista" translate="no">
        {codigos.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
      <div className="etiquetas__acciones" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginTop: '0.6rem' }}>
        <Boton variante="fantasma" onClick={() => window.print()}>
          Imprimir etiquetas
        </Boton>
        <Boton variante="fantasma" onClick={() => void copiar()}>
          Copiar listado
        </Boton>
        <span role="status" className="campo__ayuda">
          {copiado === 'ok' ? 'Listado copiado.' : copiado === 'error' ? 'No pudimos copiar: seleccioná el listado y copialo a mano.' : ''}
        </span>
      </div>
    </section>
  );
}
