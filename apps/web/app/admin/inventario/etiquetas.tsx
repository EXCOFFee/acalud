'use client';

import { useEffect, useState } from 'react';
import { Boton } from '@/components/ui';

/** Imagen SVG (data URL) de cada símbolo, por código. */
interface Simbolos {
  qr: string;
  barras: string;
}

const aDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
/**
 * El Code 128 se estira a todo el ancho de la etiqueta: estirarlo en horizontal no altera la lectura
 * (se conserva la proporción entre barras) y engrosa la barra mínima impresa.
 */
const estirable = (svg: string) => svg.replace('<svg ', '<svg preserveAspectRatio="none" ');

/**
 * CU-31 paso 10 (RNF-01) y CU-22 A7 (V98) · Hoja de etiquetas para rotular las cajas: cada
 * asset_code con su QR, su Code 128 y el texto legible, que la APK escanea (RFM-04). Si la cámara no
 * puede, el texto sirve para el ingreso manual (RNFM-04). Al imprimir, la hoja de estilos de
 * impresión deja visible solo esta grilla.
 *
 * Los símbolos se generan en el navegador con bwip-js (MIT), cargado a demanda para no sumar peso al
 * resto del Backoffice. Se muestran como <img> SVG: una imagen no ejecuta scripts, y el código ya
 * está como texto al lado (alt vacío: decorativos para el lector de pantalla).
 */
export function ListadoEtiquetas({ codigos }: { codigos: string[] }) {
  const [copiado, setCopiado] = useState<'ok' | 'error' | null>(null);
  const [simbolos, setSimbolos] = useState<Record<string, Simbolos>>({});
  const [errorSimbolos, setErrorSimbolos] = useState(false);
  const clave = codigos.join('\n');

  useEffect(() => {
    if (clave === '') return;
    let vigente = true;
    setErrorSimbolos(false);
    import('bwip-js/browser')
      .then(({ toSVG }) => {
        const generados: Record<string, Simbolos> = {};
        for (const codigo of clave.split('\n')) {
          generados[codigo] = {
            // Corrección de errores M (la de BWIPP por defecto): tolera una etiqueta algo gastada.
            qr: aDataUrl(toSVG({ bcid: 'qrcode', text: codigo })),
            barras: aDataUrl(estirable(toSVG({ bcid: 'code128', text: codigo, height: 10, includetext: false }))),
          };
        }
        if (vigente) setSimbolos(generados);
      })
      .catch(() => {
        if (vigente) setErrorSimbolos(true);
      });
    return () => {
      vigente = false;
    };
  }, [clave]);

  if (codigos.length === 0) return null;

  async function copiar(): Promise<void> {
    try {
      await navigator.clipboard.writeText(clave);
      setCopiado('ok');
    } catch {
      setCopiado('error');
    }
  }

  return (
    <section className="hoja-etiquetas" aria-labelledby="t-etiquetas">
      <h3 id="t-etiquetas" style={{ fontSize: '1.05rem', margin: '1rem 0 0.5rem' }}>
        Etiquetas ({codigos.length})
      </h3>
      {errorSimbolos && (
        <p className="alerta alerta--error hoja-etiquetas__acciones" role="alert">
          No pudimos generar los códigos QR y de barras. Podés imprimir igual el listado con los códigos en texto.
        </p>
      )}
      <ol className="hoja-etiquetas__grilla" translate="no">
        {codigos.map((c) => {
          const s = simbolos[c];
          return (
            <li key={c} className="etiqueta-caja">
              {s && <img className="etiqueta-caja__qr" src={s.qr} alt="" width={88} height={88} />}
              <span className="etiqueta-caja__codigo">{c}</span>
              {s && <img className="etiqueta-caja__barras" src={s.barras} alt="" />}
            </li>
          );
        })}
      </ol>
      <div className="hoja-etiquetas__acciones" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginTop: '0.6rem' }}>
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
