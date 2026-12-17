'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, Insignia, Paginacion, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { precioARS } from '@/components/site-nav';
import { api, ApiError, type CompraAdminDetalle, type CompraAdminFila, type EditorialAdmin, type EstadoCompra, type RecepcionLote } from '@/lib/api';
import { fechaCalendario } from '@/lib/cotizaciones';
import { ListadoEtiquetas } from './etiquetas';
import { FormularioLote } from './form-lote';

const TAMANIO = 20;
export const ESTADO_COMPRA: Record<EstadoCompra, { etiqueta: string; variante: 'marca' | 'ok' | 'off' }> = {
  ordered: { etiqueta: 'Pendiente de recepción', variante: 'marca' },
  received: { etiqueta: 'Recibida', variante: 'ok' },
  cancelled: { etiqueta: 'Cancelada', variante: 'off' },
};

/** Paso 10, texto del CU. */
const mensajeRecepcion = (r: RecepcionLote): string =>
  `Lote #${r.numero} recibido: se sumaron ${r.unidades_b2c} unidades al stock B2C y se generaron ${r.ejemplares} ejemplares numerados en depósito para comodato`;

/** CU-31 · Pestaña "Compras a Editoriales / Lotes" (paso 3, 4–10, A2, A3). */
export function PestanaCompras({ editoriales, onCambioStock }: { editoriales: EditorialAdmin[]; onCambioStock: () => void }) {
  const [filtro, setFiltro] = useState({ editorial_id: '', estado: '', desde: '', hasta: '' });
  const [aplicado, setAplicado] = useState(filtro);
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState<{ datos: CompraAdminFila[]; total: number } | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [nuevo, setNuevo] = useState(false);
  const [exito, setExito] = useState<{ mensaje: string; codigos: string[] } | null>(null);
  const [detalleId, setDetalleId] = useState<string | null>(null);

  const cargar = useCallback((): void => {
    setEstado('cargando');
    api
      .listarComprasAdmin({
        editorial_id: aplicado.editorial_id || undefined,
        estado: (aplicado.estado || undefined) as EstadoCompra | undefined,
        desde: aplicado.desde || undefined,
        hasta: aplicado.hasta || undefined,
        pagina,
        tamanio: TAMANIO,
      })
      .then((r) => {
        setResultado({ datos: r.datos, total: r.paginacion.total });
        setEstado('ok');
      })
      .catch(() => setEstado('error'));
  }, [aplicado, pagina]);

  useEffect(() => cargar(), [cargar]);

  function listo(r: { numero: number; recepcion: RecepcionLote | null }): void {
    setNuevo(false);
    setExito(
      r.recepcion
        ? { mensaje: mensajeRecepcion(r.recepcion), codigos: r.recepcion.codigos }
        : { mensaje: `Lote #${r.numero} guardado como pendiente de recepción.`, codigos: [] },
    );
    if (r.recepcion) onCambioStock();
    cargar();
  }

  const columnas: ColumnaTabla<CompraAdminFila>[] = [
    { clave: 'numero', encabezado: 'Lote', alinear: 'derecha', render: (c) => `#${c.numero}` },
    { clave: 'fecha', encabezado: 'Fecha', render: (c) => fechaCalendario(c.fecha) },
    { clave: 'editorial', encabezado: 'Editorial', ajustar: true, render: (c) => c.editorial },
    { clave: 'factura', encabezado: 'Factura / remito', render: (c) => c.factura ?? '—' },
    { clave: 'unidades', encabezado: 'Unidades', alinear: 'derecha', render: (c) => c.unidades },
    { clave: 'total', encabezado: 'Total', alinear: 'derecha', render: (c) => precioARS(c.total) },
    { clave: 'estado', encabezado: 'Estado', render: (c) => <Insignia variante={ESTADO_COMPRA[c.estado].variante}>{ESTADO_COMPRA[c.estado].etiqueta}</Insignia> },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (c) => (
        <Boton variante={c.estado === 'ordered' ? 'primario' : 'fantasma'} aria-label={`Ver el lote #${c.numero}`} onClick={() => setDetalleId(c.id)}>
          {c.estado === 'ordered' ? 'Recibir o cancelar' : 'Ver'}
        </Boton>
      ),
    },
  ];

  return (
    <>
      {exito ? (
        <Alerta tipo="ok">
          {exito.mensaje}
          <ListadoEtiquetas codigos={exito.codigos} />
        </Alerta>
      ) : null}

      <search>
        <form
          aria-label="Filtrar compras"
          onSubmit={(e) => {
            e.preventDefault();
            setPagina(1);
            setAplicado({ ...filtro });
          }}
          style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'flex-end' }}
        >
          <div style={{ flex: '1 1 12rem' }}>
            <Selector id="fc_editorial" name="editorial_id" etiqueta="Editorial" value={filtro.editorial_id} onChange={(e) => setFiltro((f) => ({ ...f, editorial_id: e.target.value }))}>
              <option value="">Todas</option>
              {editoriales.map((ed) => (
                <option key={ed.id} value={ed.id}>
                  {ed.nombre}
                </option>
              ))}
            </Selector>
          </div>
          <div style={{ flex: '0 1 12rem' }}>
            <Selector id="fc_estado" name="estado" etiqueta="Estado" value={filtro.estado} onChange={(e) => setFiltro((f) => ({ ...f, estado: e.target.value }))}>
              <option value="">Todos</option>
              {(Object.keys(ESTADO_COMPRA) as EstadoCompra[]).map((k) => (
                <option key={k} value={k}>
                  {ESTADO_COMPRA[k].etiqueta}
                </option>
              ))}
            </Selector>
          </div>
          <div style={{ flex: '0 1 10rem' }}>
            <Campo id="fc_desde" name="desde" etiqueta="Desde" type="date" value={filtro.desde} max={filtro.hasta || undefined} onChange={(e) => setFiltro((f) => ({ ...f, desde: e.target.value }))} />
          </div>
          <div style={{ flex: '0 1 10rem' }}>
            <Campo id="fc_hasta" name="hasta" etiqueta="Hasta" type="date" value={filtro.hasta} min={filtro.desde || undefined} onChange={(e) => setFiltro((f) => ({ ...f, hasta: e.target.value }))} />
          </div>
          <div style={{ marginBottom: '1rem', display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <Boton variante="fantasma" type="submit">
              Aplicar
            </Boton>
            <Boton
              variante="primario"
              type="button"
              onClick={() => {
                setExito(null);
                setNuevo(true);
              }}
            >
              Registrar Nuevo Lote / Compra
            </Boton>
          </div>
        </form>
      </search>

      {estado === 'cargando' ? <EstadoCarga>Cargando compras…</EstadoCarga> : null}
      {estado === 'error' ? <EstadoError titulo="No pudimos cargar las compras" /> : null}
      {estado === 'ok' && resultado ? (
        resultado.datos.length === 0 ? (
          <Alerta tipo="aviso">No hay compras que coincidan con los filtros.</Alerta>
        ) : (
          <>
            <Tabla titulo="Compras a editoriales (las pendientes primero)" columnas={columnas} filas={resultado.datos} claveFila={(c) => c.id} />
            <Paginacion pagina={pagina} tamanio={TAMANIO} total={resultado.total} onCambiar={setPagina} />
          </>
        )
      ) : null}

      <Dialogo abierto={nuevo} onCerrar={() => setNuevo(false)} titulo="Registrar Nuevo Lote / Compra" ancho="ancho">
        {nuevo ? <FormularioLote editoriales={editoriales} onListo={listo} /> : null}
      </Dialogo>

      {detalleId ? (
        <DetalleCompra
          key={detalleId}
          id={detalleId}
          onCerrar={() => setDetalleId(null)}
          onCambio={(r) => {
            if (r) {
              setExito({ mensaje: mensajeRecepcion(r), codigos: r.codigos });
              onCambioStock();
            }
            cargar();
          }}
        />
      ) : null}
    </>
  );
}

/** Detalle del lote; si está pendiente: recibir (A2, con ajuste de distribución) o cancelar (A3). */
function DetalleCompra({ id, onCerrar, onCambio }: { id: string; onCerrar: () => void; onCambio: (r: RecepcionLote | null) => void }) {
  const [c, setC] = useState<CompraAdminDetalle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [distribucion, setDistribucion] = useState<Record<string, { retail: string; comodato: string }>>({});
  const [accion, setAccion] = useState<'recibir' | 'cancelar' | null>(null);
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    api
      .verCompraAdmin(id)
      .then((d) => {
        setC(d);
        setDistribucion(Object.fromEntries(d.items.map((i) => [i.producto_id, { retail: String(i.retail), comodato: String(i.comodato) }])));
      })
      .catch(() => setError('No pudimos abrir la compra.'));
  }, [id]);

  async function confirmar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!c) return;
    setError(null);
    if (accion === 'cancelar' && motivo.trim() === '') {
      setError('Ingresá el motivo de la cancelación.');
      return;
    }
    setEnviando(true);
    try {
      if (accion === 'recibir') {
        const r = await api.recibirCompraAdmin(
          id,
          c.items.map((i) => ({ producto_id: i.producto_id, retail: Number(distribucion[i.producto_id]!.retail), comodato: Number(distribucion[i.producto_id]!.comodato) })),
        );
        onCambio(r);
      } else {
        await api.cancelarCompraAdmin(id, motivo.trim());
        onCambio(null);
      }
      onCerrar();
    } catch (err) {
      setError(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos completar la operación.') : 'No pudimos conectar. Intentá nuevamente.');
    } finally {
      setEnviando(false);
    }
  }

  const pendiente = c?.estado === 'ordered';

  return (
    <Dialogo abierto onCerrar={onCerrar} titulo={c ? `Lote #${c.numero}` : 'Lote'} ancho="ancho">
      {c === null && !error ? <EstadoCarga>Cargando…</EstadoCarga> : null}
      {error ? <Alerta tipo="error">{error}</Alerta> : null}
      {c ? (
        <form noValidate onSubmit={(e) => void confirmar(e)}>
          <dl className="datos-lista" style={{ marginBottom: '1rem' }}>
            <dt>Editorial</dt>
            <dd>
              {c.editorial}
              {c.marca_propia ? ' (producción propia)' : ''}
            </dd>
            <dt>Fecha</dt>
            <dd>{fechaCalendario(c.fecha)}</dd>
            <dt>Factura / remito</dt>
            <dd>{c.factura ?? '—'}</dd>
            <dt>Estado</dt>
            <dd>
              <Insignia variante={ESTADO_COMPRA[c.estado].variante}>{ESTADO_COMPRA[c.estado].etiqueta}</Insignia>
            </dd>
            <dt>Registrada por</dt>
            <dd>{c.registrada_por ?? '—'}</dd>
            {c.notas ? (
              <>
                <dt>Observaciones</dt>
                <dd>{c.notas}</dd>
              </>
            ) : null}
            <dt>Total</dt>
            <dd>
              <strong>{precioARS(c.total)}</strong>
            </dd>
          </dl>

          <Tabla
            titulo="Juegos del lote"
            columnas={[
              { clave: 'juego', encabezado: 'Juego', ajustar: true, render: (i: CompraAdminDetalle['items'][number]) => `${i.titulo}${i.sku ? ` · ${i.sku}` : ''}` },
              { clave: 'cantidad', encabezado: 'Total', alinear: 'derecha', render: (i: CompraAdminDetalle['items'][number]) => i.cantidad },
              {
                clave: 'retail',
                encabezado: 'Stock B2C',
                alinear: 'derecha',
                render: (i: CompraAdminDetalle['items'][number]) =>
                  pendiente && accion === 'recibir' ? (
                    <Campo
                      id={`dist_r_${i.producto_id}`}
                      etiqueta={`Stock B2C de ${i.titulo}`}
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={distribucion[i.producto_id]!.retail}
                      onChange={(e) => setDistribucion((d) => ({ ...d, [i.producto_id]: { ...d[i.producto_id]!, retail: e.target.value } }))}
                    />
                  ) : (
                    i.retail
                  ),
              },
              {
                clave: 'comodato',
                encabezado: 'Comodato',
                alinear: 'derecha',
                render: (i: CompraAdminDetalle['items'][number]) =>
                  pendiente && accion === 'recibir' ? (
                    <Campo
                      id={`dist_c_${i.producto_id}`}
                      etiqueta={`Comodato de ${i.titulo}`}
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={distribucion[i.producto_id]!.comodato}
                      onChange={(e) => setDistribucion((d) => ({ ...d, [i.producto_id]: { ...d[i.producto_id]!, comodato: e.target.value } }))}
                    />
                  ) : (
                    i.comodato
                  ),
              },
              { clave: 'costo', encabezado: 'Costo unit.', alinear: 'derecha', render: (i: CompraAdminDetalle['items'][number]) => precioARS(i.costo_unitario) },
              { clave: 'subtotal', encabezado: 'Subtotal', alinear: 'derecha', render: (i: CompraAdminDetalle['items'][number]) => precioARS(i.subtotal) },
            ]}
            filas={c.items}
            claveFila={(i) => i.producto_id}
          />

          <ListadoEtiquetas codigos={c.codigos.map((x) => x.codigo)} />

          {pendiente && accion === 'cancelar' ? (
            <div className="campo" style={{ marginTop: '1rem' }}>
              <label className="campo__label" htmlFor="motivo_cancelacion">
                Motivo de la cancelación *
              </label>
              <textarea id="motivo_cancelacion" className="campo__input" rows={2} maxLength={2000} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            </div>
          ) : null}

          {pendiente ? (
            <div className="dialogo__acciones">
              {accion === null ? (
                <>
                  <Boton variante="peligro" type="button" onClick={() => setAccion('cancelar')}>
                    Cancelar Compra
                  </Boton>
                  <Boton variante="primario" type="button" onClick={() => setAccion('recibir')}>
                    Confirmar Recepción Física
                  </Boton>
                </>
              ) : (
                <>
                  <Boton variante="fantasma" type="button" onClick={() => setAccion(null)} disabled={enviando}>
                    Volver
                  </Boton>
                  <Boton variante={accion === 'cancelar' ? 'peligro' : 'primario'} type="submit" cargando={enviando}>
                    {accion === 'cancelar' ? 'Confirmar cancelación' : 'Recibir el lote'}
                  </Boton>
                </>
              )}
            </div>
          ) : null}
        </form>
      ) : null}
    </Dialogo>
  );
}
