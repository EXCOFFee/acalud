'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Alerta,
  Boton,
  Campo,
  Dialogo,
  EstadoCarga,
  EstadoError,
  EstadoVacio,
  IconoCarrito,
  IconoPaquete,
  Insignia,
  Paginacion,
  Selector,
  Tabla,
  type ColumnaTabla,
} from '@/components/ui';
import { precioARS, SiteNav } from '@/components/site-nav';
import { TAMANIO_MAXIMO_COMPROBANTE_MB, validarComprobante } from '@/components/pago-b2b';
import {
  ESTADO_PEDIDO,
  ETIQUETA_MEDIO_PAGO,
  PASOS_PEDIDO,
  estadoVisible,
  fechaCorta,
} from '@/lib/pedidos';
import {
  api,
  ApiError,
  type DetalleOrdenHistorial,
  type EstadoPedido,
  type FiltroPedidos,
  type OrdenHistorial,
  type ResultadoPaginado,
} from '@/lib/api';

const TAMANIO_PAGINA = 20; // RNF-004: paginado cuando hay muchas órdenes

export default function PedidosPage() {
  const router = useRouter();
  const [filtro, setFiltro] = useState<FiltroPedidos>({
    orden_por: 'created_at',
    orden_dir: 'desc',
    pagina: 1,
    limite: TAMANIO_PAGINA,
  });
  const [rangoError, setRangoError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoPaginado<OrdenHistorial> | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');

  const [detalleId, setDetalleId] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<DetalleOrdenHistorial | null>(null);
  const [detalleEstado, setDetalleEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');

  const [archivo, setArchivo] = useState<File | null>(null);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [descargando, setDescargando] = useState(false);

  useEffect(() => {
    let vivo = true;
    // A5: rango invertido → mensaje sin consultar.
    if (filtro.desde && filtro.hasta && filtro.desde > filtro.hasta) {
      setRangoError("La fecha 'desde' no puede ser posterior a la fecha 'hasta'.");
      return;
    }
    setRangoError(null);
    setEstado('cargando');
    api
      .listarPedidos(filtro)
      .then((r) => {
        if (!vivo) return;
        setResultado(r);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (!vivo) return;
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/cuenta/pedidos');
        else setEstado('error');
      });
    return () => {
      vivo = false;
    };
  }, [filtro, router]);

  async function abrirDetalle(id: string): Promise<void> {
    setDetalleId(id);
    setDetalle(null);
    setDetalleEstado('cargando');
    setArchivo(null);
    setErrorArchivo(null);
    setAviso(null);
    try {
      const d = await api.verPedido(id);
      setDetalle(d);
      setDetalleEstado('ok');
    } catch {
      setDetalleEstado('error');
    }
  }

  async function recargarDetalle(id: string): Promise<void> {
    try {
      setDetalle(await api.verPedido(id));
    } catch {
      /* se conserva lo que ya se mostraba */
    }
  }

  // CU-13 RNF-02: el comprobante se abre con un enlace firmado y de vida corta.
  async function verComprobante(): Promise<void> {
    if (!detalleId) return;
    setAviso(null);
    try {
      const r = await api.verComprobantePedido(detalleId);
      window.open(r.url, '_blank', 'noopener,noreferrer');
    } catch {
      setAviso('No pudimos abrir el comprobante. Probá de nuevo en un momento.');
    }
  }

  // CU-13 A3: adjuntar (o reemplazar) el comprobante de una transferencia pendiente.
  async function subirComprobante(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!detalleId) return;
    const err = validarComprobante(archivo, 'transfer');
    setErrorArchivo(err);
    if (err || !archivo) return;
    setSubiendo(true);
    setAviso(null);
    try {
      await api.adjuntarComprobante(detalleId, archivo);
      setArchivo(null);
      setAviso('Comprobante recibido. Te avisaremos por correo en cuanto confirmemos la acreditación.');
      await recargarDetalle(detalleId);
      setFiltro((f) => ({ ...f })); // refresca la lista: pasa a "En revisión de transferencia"
    } catch (error) {
      setErrorArchivo(error instanceof ApiError && error.status < 500 ? error.message : 'No pudimos subir el comprobante. Probá de nuevo.');
    } finally {
      setSubiendo(false);
    }
  }

  // CU-13 A4: descarga del comprobante resumen (PDF).
  async function descargarPdf(): Promise<void> {
    if (!detalleId || !detalle) return;
    setDescargando(true);
    setAviso(null);
    try {
      const blob = await api.descargarResumenPedido(detalleId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `acalud-compra-${detalle.numero}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setAviso('No pudimos generar el comprobante. Probá de nuevo en un momento.');
    } finally {
      setDescargando(false);
    }
  }

  const hayFiltros = Boolean(filtro.estado || filtro.desde || filtro.hasta || filtro.q);
  const limpiarFiltros = (): void =>
    setFiltro((f) => ({ orden_por: f.orden_por, orden_dir: f.orden_dir, pagina: 1, limite: f.limite }));

  const columnas: ColumnaTabla<OrdenHistorial>[] = [
    { clave: 'numero', encabezado: 'Número', render: (o) => o.numero },
    { clave: 'fecha', encabezado: 'Fecha', render: (o) => fechaCorta(o.fecha) },
    { clave: 'productos', encabezado: 'Productos', ajustar: true, alinear: 'derecha', render: (o) => o.cantidad_productos },
    { clave: 'medio', encabezado: 'Medio de pago', render: (o) => ETIQUETA_MEDIO_PAGO[o.medio_pago] },
    { clave: 'total', encabezado: 'Total', alinear: 'derecha', render: (o) => precioARS(o.total) },
    {
      clave: 'estado',
      encabezado: 'Estado',
      render: (o) => {
        const e = estadoVisible(o.estado, o.medio_pago, o.comprobante_cargado);
        return <Insignia variante={e.variante}>{e.etiqueta}</Insignia>;
      },
    },
    {
      clave: 'accion',
      encabezado: '',
      render: (o) => (
        <Boton variante="fantasma" onClick={() => abrirDetalle(o.id)} aria-label={`Ver detalle del pedido ${o.numero}`}>
          Ver detalle
        </Boton>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Tu cuenta</p>
        <h1 style={{ fontSize: 'clamp(1.8rem, 5vw, 2.6rem)', margin: '0.3rem 0 1.2rem' }}>Mis pedidos</h1>

        <div className="filtros" role="search" aria-label="Filtrar tus compras">
          <Selector
            id="filtro-estado"
            etiqueta="Estado"
            value={filtro.estado ?? ''}
            onChange={(e) => setFiltro((f) => ({ ...f, estado: (e.target.value || undefined) as EstadoPedido | undefined, pagina: 1 }))}
          >
            <option value="">Todos los estados</option>
            {(Object.keys(ESTADO_PEDIDO) as EstadoPedido[]).map((e) => (
              <option key={e} value={e}>
                {ESTADO_PEDIDO[e].etiqueta}
              </option>
            ))}
          </Selector>
          <Campo
            id="filtro-desde"
            etiqueta="Desde"
            type="date"
            value={filtro.desde ?? ''}
            onChange={(e) => setFiltro((f) => ({ ...f, desde: e.target.value || undefined, pagina: 1 }))}
          />
          <Campo
            id="filtro-hasta"
            etiqueta="Hasta"
            type="date"
            value={filtro.hasta ?? ''}
            error={rangoError ?? undefined}
            onChange={(e) => setFiltro((f) => ({ ...f, hasta: e.target.value || undefined, pagina: 1 }))}
          />
          <Campo
            id="filtro-q"
            etiqueta="Buscar por número o juego"
            type="search"
            value={filtro.q ?? ''}
            maxLength={100}
            onChange={(e) => setFiltro((f) => ({ ...f, q: e.target.value || undefined, pagina: 1 }))}
          />
          <Selector
            id="filtro-orden"
            etiqueta="Ordenar por"
            value={filtro.orden_por ?? 'created_at'}
            onChange={(e) => setFiltro((f) => ({ ...f, orden_por: e.target.value as FiltroPedidos['orden_por'], pagina: 1 }))}
          >
            <option value="created_at">Fecha</option>
            <option value="total_amount">Total</option>
          </Selector>
          <Boton variante="fantasma" onClick={() => setFiltro((f) => ({ ...f, orden_dir: f.orden_dir === 'asc' ? 'desc' : 'asc' }))}>
            {filtro.orden_dir === 'asc' ? '↑ Ascendente' : '↓ Descendente'}
          </Boton>
        </div>

        {estado === 'cargando' ? <EstadoCarga>Cargando tus pedidos…</EstadoCarga> : null}

        {estado === 'error' ? (
          <EstadoError titulo="No pudimos cargar tu historial de compras en este momento">
            <Boton variante="primario" onClick={() => setFiltro((f) => ({ ...f }))}>
              Reintentar
            </Boton>
          </EstadoError>
        ) : null}

        {estado === 'ok' && resultado && resultado.items.length === 0 && hayFiltros ? (
          <EstadoVacio
            icono={<IconoCarrito size={40} />}
            titulo="No encontramos compras con los criterios seleccionados"
            accion={
              <Boton variante="primario" onClick={limpiarFiltros}>
                Limpiar filtros
              </Boton>
            }
          />
        ) : null}

        {estado === 'ok' && resultado && resultado.items.length === 0 && !hayFiltros ? (
          <EstadoVacio
            icono={<IconoCarrito size={40} />}
            titulo="Aún no realizaste compras en la tienda de Acalud"
            accion={
              <Boton variante="primario" href="/catalogo">
                Explorar Catálogo Curado
              </Boton>
            }
          />
        ) : null}

        {estado === 'ok' && resultado && resultado.items.length > 0 ? (
          <>
            <Tabla columnas={columnas} filas={resultado.items} claveFila={(o) => o.id} />
            <Paginacion
              pagina={resultado.pagina_actual}
              tamanio={filtro.limite ?? TAMANIO_PAGINA}
              total={resultado.total_items}
              onCambiar={(pagina) => setFiltro((f) => ({ ...f, pagina }))}
            />
          </>
        ) : null}
      </main>

      <Dialogo
        abierto={detalleId !== null}
        onCerrar={() => setDetalleId(null)}
        titulo={detalle ? `Pedido ${detalle.numero}` : 'Detalle del pedido'}
      >
        <>
            {detalleEstado === 'cargando' ? <EstadoCarga>Cargando el detalle…</EstadoCarga> : null}
            {detalleEstado === 'error' ? <EstadoError titulo="No pudimos cargar este pedido" /> : null}
            {detalleEstado === 'ok' && detalle ? (
              <div>
                <p style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', color: 'var(--tinta-suave)', flexWrap: 'wrap' }}>
                  {fechaCorta(detalle.fecha)}
                  <Insignia variante={estadoVisible(detalle.estado, detalle.medio_pago, detalle.comprobante_cargado).variante}>
                    {estadoVisible(detalle.estado, detalle.medio_pago, detalle.comprobante_cargado).etiqueta}
                  </Insignia>
                  <span>{ETIQUETA_MEDIO_PAGO[detalle.medio_pago]}</span>
                </p>

                {detalle.estado === 'cancelled' ? (
                  <Alerta tipo="aviso">Este pedido fue cancelado.</Alerta>
                ) : (
                  <ol className="linea-pasos" aria-label="Avance del pedido">
                    {PASOS_PEDIDO.map((p, i) => {
                      const actual = PASOS_PEDIDO.findIndex((x) => x.estado === (detalle.estado === 'under_review' ? 'pending' : detalle.estado));
                      return (
                        <li key={p.estado} data-hecho={i <= actual ? '' : undefined} aria-current={i === actual ? 'step' : undefined}>
                          {p.etiqueta}
                        </li>
                      );
                    })}
                  </ol>
                )}

                <ul className="lista-lineas" aria-label="Juegos comprados">
                  {detalle.lineas.map((l) => (
                    <li key={l.juego_id} className="linea-compra">
                      {l.imagen_url ? <img src={l.imagen_url} alt="" width={56} height={56} loading="lazy" className="linea-compra__img" /> : <span className="linea-compra__img" aria-hidden="true" />}
                      <div className="linea-compra__cuerpo">
                        <strong>{l.nombre}</strong>
                        {l.editorial ? <span className="juego__meta">{l.editorial}</span> : null}
                        <span className="juego__meta">
                          {l.cantidad} × {precioARS(l.precio_unitario)}
                          {l.descuento_pct > 0 ? ` (−${l.descuento_pct}% por volumen)` : ''}
                        </span>
                        {l.disponible ? (
                          <span className="linea-compra__acciones">
                            <Link href={`/catalogo/juego?id=${l.juego_id}`}>Ver ficha</Link>
                            {l.puede_resenar ? <Link href={`/catalogo/juego?id=${l.juego_id}#resenas`}>Dejar una reseña</Link> : null}
                          </span>
                        ) : (
                          <span className="juego__meta">Este juego ya no está disponible en el catálogo.</span>
                        )}
                      </div>
                      <span className="linea-compra__subtotal">{precioARS(l.subtotal)}</span>
                    </li>
                  ))}
                </ul>

                <div style={{ marginTop: '0.9rem' }}>
                  <div className="dato">
                    <span className="dato__k">Subtotal</span>
                    <span className="dato__v">{precioARS(detalle.subtotal)}</span>
                  </div>
                  {detalle.descuento_total > 0 ? (
                    <div className="dato">
                      <span className="dato__k">Descuento por volumen</span>
                      <span className="dato__v">−{precioARS(detalle.descuento_total)}</span>
                    </div>
                  ) : null}
                  <div className="dato">
                    <span className="dato__k">Envío</span>
                    <span className="dato__v">{detalle.envio_costo === 0 ? 'Sin costo' : precioARS(detalle.envio_costo)}</span>
                  </div>
                  <div className="dato">
                    <span className="dato__k">Total</span>
                    <span className="dato__v">{precioARS(detalle.total)}</span>
                  </div>
                </div>

                {detalle.domicilio.calle ? (
                  <p style={{ marginTop: '0.9rem', fontSize: '0.9rem', color: 'var(--tinta-suave)' }}>
                    Envío a: {detalle.domicilio.calle} {detalle.domicilio.numero}, {detalle.domicilio.localidad},{' '}
                    {detalle.domicilio.provincia} ({detalle.domicilio.codigo_postal})
                  </p>
                ) : null}

                <div role="status" aria-live="polite">
                  {aviso ? <Alerta tipo="aviso">{aviso}</Alerta> : null}
                </div>

                {detalle.medio_pago === 'bank_transfer' && detalle.comprobante_cargado ? (
                  <p style={{ marginTop: '0.9rem' }}>
                    <Boton variante="fantasma" onClick={() => void verComprobante()}>
                      Ver comprobante
                    </Boton>
                  </p>
                ) : null}

                {detalle.medio_pago === 'bank_transfer' && detalle.estado === 'pending' ? (
                  <form onSubmit={(e) => void subirComprobante(e)} noValidate style={{ marginTop: '0.9rem' }}>
                    <Campo
                      id="comprobante-pedido"
                      etiqueta={detalle.comprobante_cargado ? 'Reemplazar el comprobante' : 'Adjuntar el comprobante de la transferencia'}
                      type="file"
                      accept="application/pdf,image/jpeg,image/png"
                      ayuda={`PDF, JPG o PNG de hasta ${TAMANIO_MAXIMO_COMPROBANTE_MB} MB.`}
                      error={errorArchivo ?? undefined}
                      onChange={(e) => {
                        setArchivo(e.target.files?.[0] ?? null);
                        setErrorArchivo(null);
                      }}
                    />
                    <Boton variante="primario" type="submit" disabled={subiendo}>
                      {subiendo ? 'Subiendo…' : 'Enviar comprobante'}
                    </Boton>
                  </form>
                ) : null}

                <p style={{ marginTop: '0.9rem' }}>
                  <Boton variante="fantasma" onClick={() => void descargarPdf()} disabled={descargando}>
                    {descargando ? 'Generando…' : 'Descargar comprobante (PDF)'}
                  </Boton>
                </p>

                <p style={{ marginTop: '0.9rem' }}>
                  <Boton variante="primario" href={`/cuenta/pedidos/seguimiento?id=${detalle.id}`}>
                    <IconoPaquete size={18} /> Seguir pedido
                  </Boton>
                </p>
              </div>
            ) : null}
        </>
      </Dialogo>
    </>
  );
}
