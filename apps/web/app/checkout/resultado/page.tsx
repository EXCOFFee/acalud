'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, EstadoCarga } from '@/components/ui';
import { precioARS, SiteNav } from '@/components/site-nav';
import { DatosBanco } from '@/components/datos-banco';
import { TAMANIO_MAXIMO_COMPROBANTE_MB, validarComprobante } from '@/components/pago-b2b';
import { api, ApiError, type DatosTransferenciaAcalud, type DetalleOrdenHistorial } from '@/lib/api';
import { agregarAlCarrito } from '@/lib/carrito';

// RNF-005 (CU-12): consulta cada 3 s, hasta ~2 minutos antes de rendirse.
const INTERVALO_MS = 3000;
const MAX_INTENTOS = 40;

/** A4: texto literal del CU. */
const MENSAJE_PAGO_FALLIDO =
  'El pago no pudo procesarse y no se realizó ningún cargo. Podés volver a intentarlo o elegir Transferencia Bancaria.';

/**
 * CU-12 · Resultado de la compra. Mercado Pago: la orden pasa a `paid` SOLO por el webhook
 * (RN-12.4), así que esta pantalla consulta el estado; los parámetros de la URL de retorno solo
 * ajustan el mensaje de espera. Transferencia (A2): confirma el pedido, repite los datos bancarios y
 * permite adjuntar el comprobante si todavía no se cargó.
 */
export default function ResultadoCheckoutPage() {
  const router = useRouter();
  const [pedidoId, setPedidoId] = useState<string | null>(null);
  const [mpStatus, setMpStatus] = useState<string | null>(null);
  const [falloComprobantePrevio, setFalloComprobantePrevio] = useState(false);
  const [pedido, setPedido] = useState<DetalleOrdenHistorial | null>(null);
  const [agotado, setAgotado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const intentos = useRef(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('pedido_id');
    setMpStatus(params.get('status') ?? params.get('collection_status'));
    setFalloComprobantePrevio(params.get('comprobante') === 'error');
    if (!id) {
      setError('No encontramos el pedido.');
      return;
    }
    setPedidoId(id);
  }, []);

  useEffect(() => {
    if (!pedidoId) return;
    let vigente = true;

    async function consultar(): Promise<void> {
      try {
        const p = await api.verPedido(pedidoId!);
        if (!vigente) return;
        setPedido(p);
        // Transferencia: no hay nada que esperar. Mercado Pago: se espera el webhook.
        if (p.medio_pago === 'bank_transfer' || p.estado !== 'pending') return;
        intentos.current += 1;
        if (intentos.current >= MAX_INTENTOS) {
          setAgotado(true);
          return;
        }
        setTimeout(consultar, INTERVALO_MS);
      } catch (err) {
        if (!vigente) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(`/login?volver=${encodeURIComponent(`/checkout/resultado?pedido_id=${pedidoId}`)}`);
          return;
        }
        setError('No pudimos consultar el estado de tu pedido. Revisalo en Mis pedidos.');
      }
    }

    void consultar();
    return () => {
      vigente = false;
    };
  }, [pedidoId]);

  const transferencia = pedido?.medio_pago === 'bank_transfer';
  const mpPendiente = mpStatus === 'pending' || mpStatus === 'in_process';

  let titulo = 'Confirmando tu pago';
  if (pedido && transferencia) titulo = `¡Pedido #${pedido.numero} registrado!`;
  else if (pedido?.estado === 'paid') titulo = `¡Compra #${pedido.numero} confirmada!`;
  else if (pedido?.estado === 'cancelled') titulo = 'No pudimos procesar el pago';
  else if (pedido?.estado === 'under_review') titulo = 'Tu pedido está en revisión';

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor checkout checkout--angosto">
        <p className="eyebrow">Finalizar compra</p>
        <h1 className="checkout__titulo">{titulo}</h1>

        {error ? <Alerta tipo="error">{error}</Alerta> : null}

        {pedido === null && !error ? <EstadoCarga>Buscando tu pedido…</EstadoCarga> : null}

        {pedido && transferencia ? (
          <ResultadoTransferencia pedido={pedido} falloPrevio={falloComprobantePrevio} onCargado={() => setPedido({ ...pedido, comprobante_cargado: true })} />
        ) : null}

        {pedido && !transferencia && pedido.estado === 'pending' ? (
          agotado || mpPendiente ? (
            <Alerta tipo="aviso">
              {mpPendiente
                ? 'Tu pago quedó pendiente de acreditación en Mercado Pago (por ejemplo, si elegiste pagar en efectivo). Seguí las instrucciones que te dio Mercado Pago: reservamos los juegos y, cuando se acredite, te avisamos por correo.'
                : 'Todavía no recibimos la confirmación de Mercado Pago. Si ya pagaste, no hace falta que vuelvas a pagar: te avisamos por correo y podés ver el estado en Mis pedidos.'}
            </Alerta>
          ) : (
            <>
              <EstadoCarga>Estamos confirmando tu pago con Mercado Pago…</EstadoCarga>
              <p className="juego__meta">Esto puede tardar unos segundos.</p>
            </>
          )
        ) : null}

        {pedido && !transferencia && pedido.estado === 'paid' ? (
          <>
            <Alerta tipo="ok">Ya estamos preparando tu pedido. Te enviamos la confirmación por correo.</Alerta>
            <ResumenPedido pedido={pedido} />
          </>
        ) : null}

        {pedido && !transferencia && pedido.estado === 'cancelled' ? <PagoFallido pedido={pedido} /> : null}

        {pedido && !transferencia && pedido.estado === 'under_review' ? (
          <Alerta tipo="aviso">Recibimos un pago que no coincide con el total del pedido. Lo estamos revisando y te contactaremos por correo.</Alerta>
        ) : null}

        {pedido && (transferencia || pedido.estado !== 'pending' || agotado || mpPendiente) ? (
          <div className="checkout__acciones">
            <Link className="boton boton--primario" href="/cuenta/pedidos">
              Ver historial de compras
            </Link>
            {pedido.estado !== 'cancelled' ? (
              <Link className="boton boton--fantasma" href="/cuenta/pedidos">
                Seguir pedido
              </Link>
            ) : null}
            <Link href="/catalogo">Seguir comprando</Link>
          </div>
        ) : null}
      </main>
    </>
  );
}

function ResumenPedido({ pedido }: { pedido: DetalleOrdenHistorial }) {
  return (
    <div className="carrito__resumen checkout__resumen-final">
      <ul className="checkout__lineas">
        {pedido.lineas.map((l) => (
          <li key={l.juego_id}>
            <span>
              <strong>{l.nombre}</strong>
              <span className="juego__meta checkout__detalle-linea">
                {l.cantidad} × {precioARS(l.precio_unitario)}
                {l.descuento_pct > 0 ? ` (−${l.descuento_pct}% por volumen)` : ''}
              </span>
            </span>
            <span className="checkout__importe">{precioARS(l.cantidad * l.precio_unitario)}</span>
          </li>
        ))}
      </ul>
      <dl className="carrito__totales">
        <div>
          <dt>Envío</dt>
          <dd>{pedido.envio_costo === 0 ? 'Sin costo' : precioARS(pedido.envio_costo)}</dd>
        </div>
        <div className="carrito__total">
          <dt>Total</dt>
          <dd>{precioARS(pedido.total)}</dd>
        </div>
      </dl>
    </div>
  );
}

/** A4: la orden se canceló y el stock volvió. Se ofrece rearmar el carrito con lo que siga disponible. */
function PagoFallido({ pedido }: { pedido: DetalleOrdenHistorial }) {
  const router = useRouter();
  const [rearmando, setRearmando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  async function rearmar(): Promise<void> {
    setRearmando(true);
    const sinStock: string[] = [];
    for (const l of pedido.lineas) {
      try {
        await agregarAlCarrito(l.juego_id, l.cantidad);
      } catch {
        sinStock.push(l.nombre);
      }
    }
    if (sinStock.length === pedido.lineas.length) {
      setAviso('Ninguno de los juegos de este pedido tiene stock suficiente en este momento.');
      setRearmando(false);
      return;
    }
    router.push('/carrito');
  }

  return (
    <>
      <Alerta tipo="error">{MENSAJE_PAGO_FALLIDO}</Alerta>
      {aviso ? <Alerta tipo="aviso">{aviso}</Alerta> : null}
      <div className="checkout__acciones">
        <Boton onClick={() => void rearmar()} cargando={rearmando}>
          Volver a armar el carrito
        </Boton>
      </div>
    </>
  );
}

/** A2: datos para transferir y comprobante opcional (si no se adjuntó en el checkout). */
function ResultadoTransferencia({
  pedido,
  falloPrevio,
  onCargado,
}: {
  pedido: DetalleOrdenHistorial;
  falloPrevio: boolean;
  onCargado: () => void;
}) {
  const [datos, setDatos] = useState<DatosTransferenciaAcalud | null>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [subido, setSubido] = useState(false);

  useEffect(() => {
    api
      .mediosDePago()
      .then((m) => setDatos(m.transferencia))
      .catch(() => setDatos(null));
  }, []);

  async function subir(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const err = validarComprobante(archivo, 'transfer');
    setErrorArchivo(err);
    if (err || !archivo) return;
    setSubiendo(true);
    try {
      await api.adjuntarComprobante(pedido.id, archivo);
      setSubido(true);
      onCargado();
    } catch (error) {
      setErrorArchivo(error instanceof ApiError && error.status < 500 ? error.message : 'No pudimos subir el comprobante. Probá de nuevo.');
    } finally {
      setSubiendo(false);
    }
  }

  return (
    <>
      <Alerta tipo="ok">Verificaremos tu transferencia y te avisaremos en cuanto confirmemos el pago.</Alerta>
      <div className="tarjeta checkout__banco">
        <h2 className="checkout__subtitulo">Transferí {precioARS(pedido.total)}</h2>
        {datos ? <DatosBanco datos={datos} /> : null}
        {datos ? (
          <p className="juego__meta">Reservamos los juegos durante {datos.vigencia_horas} horas hábiles. Usá el número de pedido #{pedido.numero} como referencia.</p>
        ) : null}
      </div>

      {subido ? <Alerta tipo="ok">Recibimos tu comprobante.</Alerta> : null}

      {!pedido.comprobante_cargado && pedido.estado === 'pending' ? (
        <form className="tarjeta checkout__banco" onSubmit={(e) => void subir(e)} noValidate>
          {falloPrevio ? <Alerta tipo="error">No pudimos adjuntar el comprobante que elegiste. Probá de nuevo acá o más tarde desde Mis pedidos.</Alerta> : null}
          <div className="campo">
            <label className="campo__label" htmlFor="comprobante">
              Comprobante de la transferencia (opcional)
            </label>
            <input
              id="comprobante"
              name="comprobante"
              type="file"
              className="campo__input"
              accept="application/pdf,image/jpeg,image/png"
              aria-invalid={errorArchivo ? true : undefined}
              aria-describedby={errorArchivo ? 'comprobante-error' : 'comprobante-ayuda'}
              onChange={(e) => {
                setArchivo(e.target.files?.[0] ?? null);
                setErrorArchivo(null);
              }}
            />
            {errorArchivo ? (
              <p id="comprobante-error" className="campo__error" role="alert">
                {errorArchivo}
              </p>
            ) : (
              <span id="comprobante-ayuda" className="campo__ayuda">
                PDF, JPG o PNG, hasta {TAMANIO_MAXIMO_COMPROBANTE_MB}&nbsp;MB. También podés subirlo después desde Mis pedidos.
              </span>
            )}
          </div>
          <Boton type="submit" variante="fantasma" cargando={subiendo}>
            Adjuntar comprobante
          </Boton>
        </form>
      ) : null}
    </>
  );
}
