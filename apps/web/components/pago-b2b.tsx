'use client';

/**
 * Piezas del pago B2B compartidas por CU-18 (aprobar presupuesto) y CU-37 (renovación y
 * reemplazo de comprobantes): el campo del comprobante y los datos para transferir.
 */

export const TAMANIO_MAXIMO_COMPROBANTE_MB = 5;
const TIPOS = ['application/pdf', 'image/jpeg', 'image/png'];

/** Validación en pantalla (CU-18 A4 / CU-37 A3). El servidor la repite con el tipo REAL del archivo. */
export function validarComprobante(archivo: File | null, metodo: 'transfer' | 'purchase_order'): string | null {
  if (archivo === null) return metodo === 'purchase_order' ? 'Adjuntá la orden de compra.' : 'Adjuntá el comprobante de la transferencia.';
  if (!TIPOS.includes(archivo.type)) return 'El comprobante debe ser un PDF, JPG o PNG.';
  if (archivo.size > TAMANIO_MAXIMO_COMPROBANTE_MB * 1024 * 1024) return `El comprobante no puede superar los ${TAMANIO_MAXIMO_COMPROBANTE_MB} MB.`;
  return null;
}

export function CampoComprobante({
  id,
  metodo,
  onCambiar,
}: {
  id: string;
  metodo: 'transfer' | 'purchase_order';
  onCambiar: (archivo: File | null) => void;
}) {
  return (
    <div className="campo">
      <label className="campo__label" htmlFor={id}>
        {metodo === 'purchase_order' ? 'Orden de compra *' : 'Comprobante de la transferencia *'}
      </label>
      <input
        id={id}
        name="comprobante"
        type="file"
        className="campo__input"
        accept={TIPOS.join(',')}
        aria-describedby={`${id}_ayuda`}
        onChange={(e) => onCambiar(e.target.files?.[0] ?? null)}
      />
      <span id={`${id}_ayuda`} className="campo__ayuda">
        PDF, JPG o PNG, hasta {TAMANIO_MAXIMO_COMPROBANTE_MB}&nbsp;MB.
      </span>
    </div>
  );
}

export function DatosTransferencia({ datos }: { datos: { cbu: string | null; alias: string | null; cuit: string | null; referencia: string } }) {
  const faltan = datos.cbu === null || datos.alias === null;
  return (
    <div className="tarjeta" style={{ marginBottom: '1rem' }}>
      <h4 style={{ fontSize: '1rem', margin: '0 0 0.4rem' }}>Datos para transferir</h4>
      {faltan ? (
        <p style={{ margin: 0 }}>Acalud todavía no publicó sus datos bancarios. Podés pagar con orden de compra.</p>
      ) : (
        <dl className="datos-lista">
          <dt>CBU</dt>
          <dd translate="no">{datos.cbu}</dd>
          <dt>Alias</dt>
          <dd translate="no">{datos.alias}</dd>
          {datos.cuit ? (
            <>
              <dt>CUIT</dt>
              <dd>{datos.cuit}</dd>
            </>
          ) : null}
          <dt>Referencia</dt>
          <dd>{datos.referencia}</dd>
        </dl>
      )}
    </div>
  );
}
