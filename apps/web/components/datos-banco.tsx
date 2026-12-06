import type { DatosTransferenciaAcalud } from '@/lib/api';

/** A2: CBU, alias, CUIT y titular de Acalud. */
export function DatosBanco({ datos }: { datos: DatosTransferenciaAcalud }) {
  return (
    <dl className="datos-lista">
      <dt>CBU</dt>
      <dd translate="no">{datos.cbu}</dd>
      {datos.alias ? (
        <>
          <dt>Alias</dt>
          <dd translate="no">{datos.alias}</dd>
        </>
      ) : null}
      {datos.cuit ? (
        <>
          <dt>CUIT</dt>
          <dd>{datos.cuit}</dd>
        </>
      ) : null}
      {datos.titular ? (
        <>
          <dt>Titular</dt>
          <dd>{datos.titular}</dd>
        </>
      ) : null}
    </dl>
  );
}
