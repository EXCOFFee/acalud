import { useId, type ReactNode } from 'react';

export interface ColumnaTabla<T> {
  clave: string;
  encabezado: string;
  render: (fila: T) => ReactNode;
  alinear?: 'izquierda' | 'derecha';
}

interface TablaProps<T> {
  columnas: ColumnaTabla<T>[];
  filas: T[];
  claveFila: (fila: T) => string;
  /**
   * Nombre de la tabla (<caption>). Con él, el contenedor con scroll se vuelve una región con
   * nombre y enfocable, para que quien usa solo teclado pueda desplazarla (Modern Web Guidance,
   * responsive-table). Opcional para no cambiar las tablas existentes.
   */
  titulo?: string;
}

/** Tabla genérica con scroll horizontal propio (nunca desborda la página). */
export function Tabla<T>({ columnas, filas, claveFila, titulo }: TablaProps<T>) {
  const idTitulo = useId();
  return (
    <div
      className="tabla-wrap"
      {...(titulo ? { role: 'region', 'aria-labelledby': idTitulo, tabIndex: 0 } : {})}
    >
      <table className="tabla">
        {titulo ? (
          <caption id={idTitulo} className="visually-hidden">
            {titulo}
          </caption>
        ) : null}
        <thead>
          <tr>
            {columnas.map((c) => (
              <th key={c.clave} style={c.alinear === 'derecha' ? { textAlign: 'right' } : undefined}>
                {c.encabezado}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((fila) => (
            <tr key={claveFila(fila)}>
              {columnas.map((c) => (
                <td key={c.clave} style={c.alinear === 'derecha' ? { textAlign: 'right' } : undefined}>
                  {c.render(fila)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
