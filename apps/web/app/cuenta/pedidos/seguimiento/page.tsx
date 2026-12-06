'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, EstadoCarga, EstadoError, IconoPaquete, Insignia } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { ESTADO_PEDIDO, etiquetaEstadoTracking, fechaCorta, fechaHoraCorta } from '@/lib/pedidos';
import { api, ApiError, type Seguimiento } from '@/lib/api';

const ETIQUETA_HITO: Record<Seguimiento['hitos'][number]['clave'], string> = {
  creado: 'Pedido creado',
  pagado: 'Pago confirmado',
  preparacion: 'En preparación',
  despachado: 'Despachado',
  entregado: 'Entregado',
};

/** Posición del último hito alcanzado en la línea de progreso. */
const HITO_ACTUAL: Record<string, number> = { pending: 0, under_review: 0, paid: 1, preparing: 2, shipped: 3, delivered: 4 };

/**
 * CU-14 · Seguir Pedido Logístico. Se llega desde el detalle de la compra (CU-13) o desde el
 * correo de despacho (CU-32). Tres bloques: línea de progreso de Acalud, datos de despacho y
 * movimientos del correo. Si el correo falla, igual se ve el estado interno y el código (RN-14.4).
 */
export default function SeguimientoPage() {
  const router = useRouter();
  const [id, setId] = useState<string | null>(null);
  const [seg, setSeg] = useState<Seguimiento | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'no_encontrado'>('cargando');
  const [actualizando, setActualizando] = useState(false);
  const [aviso, setAviso] = useState('');
  const titulo = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setId(new URLSearchParams(window.location.search).get('id') ?? '');
  }, []);

  const cargar = useCallback(
    async (pedidoId: string, manual = false): Promise<void> => {
      if (manual) setActualizando(true);
      else setEstado('cargando');
      try {
        setSeg(await api.verSeguimiento(pedidoId));
        setEstado('ok');
        if (manual) setAviso('Estado actualizado.');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          // A1 / A8: sesión ausente o vencida → login y vuelta a esta misma pantalla.
          router.replace(`/login?volver=${encodeURIComponent(`/cuenta/pedidos/seguimiento?id=${pedidoId}`)}`);
          return;
        }
        if (manual) setAviso('No pudimos actualizar el estado. Probá de nuevo.');
        else setEstado(err instanceof ApiError && err.status === 404 ? 'no_encontrado' : 'error');
      } finally {
        setActualizando(false);
      }
    },
    [router],
  );

  useEffect(() => {
    if (id === null) return;
    if (id === '') {
      setEstado('no_encontrado');
      return;
    }
    void cargar(id);
  }, [id, cargar]);

  useEffect(() => {
    if (estado === 'ok') titulo.current?.focus();
  }, [estado]);

  async function copiar(codigo: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(codigo);
      setAviso('Código copiado.');
    } catch {
      setAviso('No pudimos copiar el código. Seleccionalo y copialo a mano.');
    }
  }

  const reintentarCorreo = (): void => {
    if (id) void cargar(id, true);
  };

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Tu cuenta</p>
        <Link href="/cuenta/pedidos" className="enlace-volver">
          ‹ Volver a mis compras
        </Link>

        {estado === 'cargando' ? <EstadoCarga>Consultando el estado de tu pedido…</EstadoCarga> : null}

        {estado === 'no_encontrado' ? (
          <EstadoError titulo="No encontramos el pedido solicitado.">
            <Boton variante="primario" href="/cuenta/pedidos">
              Ir a mis compras
            </Boton>
          </EstadoError>
        ) : null}

        {estado === 'error' ? (
          <EstadoError titulo="No pudimos consultar el estado de tu pedido en este momento">
            <Boton variante="primario" onClick={() => id && void cargar(id)}>
              Reintentar
            </Boton>
          </EstadoError>
        ) : null}

        {estado === 'ok' && seg ? (
          <>
            <h1 ref={titulo} tabIndex={-1} style={{ fontSize: 'clamp(1.8rem, 5vw, 2.6rem)', margin: '0.3rem 0 0.6rem' }}>
              Seguimiento del pedido #{seg.numero}
            </h1>
            <p>
              <Insignia variante={ESTADO_PEDIDO[seg.estado].variante}>
                {seg.estado === 'cancelled' ? 'Pedido cancelado' : ESTADO_PEDIDO[seg.estado].etiqueta}
              </Insignia>
            </p>

            <div role="status" aria-live="polite">
              {aviso ? <Alerta tipo="aviso">{aviso}</Alerta> : null}
            </div>

            {seg.estado === 'cancelled' ? (
              <Alerta tipo="error">
                Este pedido fue cancelado{seg.cancelado_en ? ` el ${fechaCorta(seg.cancelado_en)}` : ''}.
              </Alerta>
            ) : (
              <>
                <section aria-labelledby="seg-progreso">
                  <h2 id="seg-progreso" className="checkout__subtitulo">
                    Avance de tu pedido
                  </h2>
                  <ol className="linea-pasos linea-pasos--vertical">
                    {seg.hitos.map((h, i) => {
                      const actual = HITO_ACTUAL[seg.estado] ?? 0;
                      return (
                        <li key={h.clave} data-hecho={i <= actual ? '' : undefined} aria-current={i === actual ? 'step' : undefined}>
                          <span>{ETIQUETA_HITO[h.clave]}</span>
                          {h.fecha ? <span className="juego__meta"> · {fechaHoraCorta(h.fecha)}</span> : null}
                        </li>
                      );
                    })}
                  </ol>
                </section>

                {seg.mensaje ? <Alerta tipo="aviso">{seg.mensaje}</Alerta> : null}
              </>
            )}

            {seg.retiro ? (
              <section aria-labelledby="seg-retiro" className="tarjeta checkout__banco">
                <h2 id="seg-retiro" className="checkout__subtitulo">
                  Retiro en el punto Acalud
                </h2>
                {seg.retiro.direccion ? (
                  <div className="dato">
                    <span className="dato__k">Dirección</span>
                    <span className="dato__v">{seg.retiro.direccion}</span>
                  </div>
                ) : null}
                <div className="dato">
                  <span className="dato__k">Horarios</span>
                  <span className="dato__v">{seg.retiro.horario ?? 'Te los informamos por correo cuando el pedido esté listo.'}</span>
                </div>
                <div className="dato">
                  <span className="dato__k">Código de orden a presentar</span>
                  <span className="dato__v">{seg.retiro.codigo_orden}</span>
                </div>
              </section>
            ) : null}

            {seg.despacho ? (
              <section aria-labelledby="seg-despacho" className="tarjeta checkout__banco">
                <h2 id="seg-despacho" className="checkout__subtitulo">
                  <IconoPaquete size={20} /> Datos de despacho
                </h2>
                <div className="dato">
                  <span className="dato__k">Operador</span>
                  <span className="dato__v">{seg.despacho.operador}</span>
                </div>
                {seg.despacho.tracking_code ? (
                  <div className="dato">
                    <span className="dato__k">Código de seguimiento</span>
                    <span className="dato__v">
                      <code>{seg.despacho.tracking_code}</code>{' '}
                      <Boton variante="fantasma" onClick={() => void copiar(seg.despacho!.tracking_code!)} aria-label="Copiar código de seguimiento">
                        Copiar código
                      </Boton>
                    </span>
                  </div>
                ) : null}
                {seg.despacho.direccion_destino ? (
                  <div className="dato">
                    <span className="dato__k">Destino</span>
                    <span className="dato__v">{seg.despacho.direccion_destino}</span>
                  </div>
                ) : null}
                {seg.movimientos.fecha_estimada_entrega ? (
                  <div className="dato">
                    <span className="dato__k">Entrega estimada</span>
                    <span className="dato__v">{fechaCorta(seg.movimientos.fecha_estimada_entrega)}</span>
                  </div>
                ) : null}
                <p>
                  <a href={seg.despacho.enlace_oficial} target="_blank" rel="noopener noreferrer">
                    Consultar en el sitio de {seg.despacho.operador} (se abre en una pestaña nueva)
                  </a>
                </p>
              </section>
            ) : null}

            {seg.despacho?.tracking_code ? (
              <section aria-labelledby="seg-movimientos">
                <h2 id="seg-movimientos" className="checkout__subtitulo">
                  Movimientos del correo
                </h2>

                {seg.movimientos.estado === 'no_disponible' ? (
                  <Alerta tipo="aviso">
                    No pudimos consultar al correo en este momento. Tu pedido sigue en camino: podés usar el código de seguimiento
                    en el sitio del correo.
                  </Alerta>
                ) : null}
                {seg.movimientos.desde_cache && seg.movimientos.estado === 'ok' ? (
                  <p className="juego__meta">
                    Último estado conocido
                    {seg.movimientos.ultima_actualizacion ? ` (${fechaHoraCorta(seg.movimientos.ultima_actualizacion)})` : ''}.
                  </p>
                ) : null}

                {seg.movimientos.estado === 'ok' ? (
                  <>
                    <p>
                      <Insignia variante={etiquetaEstadoTracking(seg.movimientos.estado_actual ?? '').variante}>
                        {etiquetaEstadoTracking(seg.movimientos.estado_actual ?? '').etiqueta}
                      </Insignia>
                    </p>
                    <ul className="linea-tiempo">
                      {seg.movimientos.eventos.map((e, i) => (
                        <li key={i}>
                          {e.fecha ? <div className="linea-tiempo__fecha">{fechaHoraCorta(e.fecha)}</div> : null}
                          <div className="linea-tiempo__desc">{e.descripcion}</div>
                          {e.ubicacion ? <div className="linea-tiempo__ubicacion">{e.ubicacion}</div> : null}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}

                <Boton variante="fantasma" onClick={reintentarCorreo} disabled={actualizando}>
                  {actualizando ? 'Actualizando…' : seg.movimientos.estado === 'no_disponible' ? 'Reintentar consulta' : '↻ Actualizar estado'}
                </Boton>
              </section>
            ) : (
              <p>
                <Boton variante="fantasma" onClick={reintentarCorreo} disabled={actualizando}>
                  {actualizando ? 'Actualizando…' : '↻ Actualizar estado'}
                </Boton>
              </p>
            )}

          </>
        ) : null}
      </main>
    </>
  );
}
