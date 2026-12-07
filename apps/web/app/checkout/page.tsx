'use client';

import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, EstadoCarga } from '@/components/ui';
import { precioARS, SiteNav } from '@/components/site-nav';
import { DatosBanco } from '@/components/datos-banco';
import { TAMANIO_MAXIMO_COMPROBANTE_MB, validarComprobante } from '@/components/pago-b2b';
import {
  api,
  ApiError,
  PROBLEMA_CHECKOUT_SIN_STOCK,
  PROBLEMA_IMPORTES_ACTUALIZADOS,
  type CarritoView,
  type DatosTransferenciaAcalud,
  type MedioPago,
  type ModalidadEnvio,
  type OpcionEnvio,
  type ResumenImportes,
} from '@/lib/api';
import { avisarCambioCarrito } from '@/lib/carrito-local';
import {
  borrarEnvioElegido,
  codigoPostalValido,
  guardarEnvioElegido,
  interpretarFalloEnvio,
  leerEnvioElegido,
  MENSAJE_CP_INVALIDO,
  plazoTexto,
} from '@/lib/envio';

type Paso = 1 | 2 | 3;
const PASOS: { n: Paso; titulo: string }[] = [
  { n: 1, titulo: 'Entrega' },
  { n: 2, titulo: 'Medio de pago' },
  { n: 3, titulo: 'Resumen' },
];

type FalloConfirmacion =
  | { tipo: 'sin-stock'; mensaje: string; juegos: { nombre: string; disponible: number }[] } // A3
  | { tipo: 'importes'; mensaje: string } // A7
  | { tipo: 'error'; mensaje: string }; // A8

/** Comprobante opcional (A2): si se adjunta, tiene que ser PDF/JPG/PNG de hasta 5 MB (A8). */
function errorComprobante(archivo: File | null): string | null {
  return archivo === null ? null : validarComprobante(archivo, 'transfer');
}

/**
 * CU-12 v2 · Finalizar compra B2C en tres pasos (paso 3 del CU): entrega y envío, medio de pago y
 * resumen. Los importes los calcula siempre el servidor; el total que se ve viaja como
 * `total_esperado` para detectar un cambio de precio o de envío entre medio (A7).
 */
export default function CheckoutPage() {
  const router = useRouter();
  const [paso, setPaso] = useState<Paso>(1);
  const titulo = useRef<HTMLHeadingElement>(null);

  const [carrito, setCarrito] = useState<CarritoView | null>(null);
  const [cargaError, setCargaError] = useState<string | null>(null);

  // Paso 1 · entrega
  const [dom, setDom] = useState({ calle: '', numero: '', codigo_postal: '', provincia: '', localidad: '' });
  const [opciones, setOpciones] = useState<OpcionEnvio[]>([]);
  const [modalidad, setModalidad] = useState<ModalidadEnvio | null>(null);
  const [cotizando, setCotizando] = useState(false);
  const [envioError, setEnvioError] = useState<string | null>(null);
  const [erroresDom, setErroresDom] = useState<Partial<Record<keyof typeof dom, string>>>({});

  // Paso 2 · medio de pago
  const [transferencia, setTransferencia] = useState<DatosTransferenciaAcalud | null>(null);
  const [medio, setMedio] = useState<MedioPago>('mercado_pago');
  const [comprobante, setComprobante] = useState<File | null>(null);
  const [comprobanteError, setComprobanteError] = useState<string | null>(null);

  // Paso 3 · confirmación
  const [resumenServidor, setResumenServidor] = useState<ResumenImportes | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [fallo, setFallo] = useState<FalloConfirmacion | null>(null);

  const opcion = opciones.find((o) => o.modalidad === modalidad) ?? null;
  const retiro = modalidad === 'acalud_pickup';

  async function cargarCarrito(): Promise<void> {
    try {
      const c = await api.verCarrito();
      setCarrito(c);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login?volver=/checkout'); // A1: el carrito del navegador se suma al iniciar sesión
        return;
      }
      setCargaError('No pudimos cargar tu carrito. Probá de nuevo en unos segundos.');
    }
  }

  // Paso 2 del CU: sesión + carrito revalidado; se retoma el envío elegido en el carrito (CU-11).
  useEffect(() => {
    void cargarCarrito();
    api
      .mediosDePago()
      .then((m) => setTransferencia(m.transferencia))
      .catch(() => setTransferencia(null));
    const elegido = leerEnvioElegido();
    if (elegido) {
      setDom((d) => ({ ...d, codigo_postal: elegido.codigo_postal }));
      void cotizar(elegido.codigo_postal, elegido.modalidad);
    }
  }, []);

  // Al cambiar de paso, el foco va al título del paso (lectores de pantalla y teclado).
  const montado = useRef(false);
  useEffect(() => {
    if (!montado.current) {
      montado.current = true;
      return;
    }
    titulo.current?.focus();
  }, [paso]);

  async function cotizar(cp: string, preferida?: ModalidadEnvio): Promise<void> {
    setEnvioError(null);
    if (!codigoPostalValido(cp)) {
      setEnvioError(MENSAJE_CP_INVALIDO);
      return;
    }
    setCotizando(true);
    try {
      const c = await api.verCarrito();
      setCarrito(c);
      if (c.lineas.length === 0) return;
      const normal = cp.trim().toUpperCase();
      const r = await api.calcularEnvio(
        normal,
        c.lineas.map((l) => ({ product_id: l.juego_id, quantity: l.cantidad })),
      );
      setOpciones(r.opciones);
      const elegida = r.opciones.find((o) => o.modalidad === preferida) ?? r.opciones[0] ?? null;
      setModalidad(elegida?.modalidad ?? null);
      if (elegida) guardarEnvioElegido(normal, elegida);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return router.replace('/login?volver=/checkout');
      setOpciones([]);
      setModalidad(null);
      setEnvioError(interpretarFalloEnvio(err).mensaje);
    } finally {
      setCotizando(false);
    }
  }

  const cambiarDom =
    (campo: keyof typeof dom) =>
    (e: ChangeEvent<HTMLInputElement>): void => {
      setDom((d) => ({ ...d, [campo]: e.target.value }));
      setErroresDom((x) => ({ ...x, [campo]: undefined }));
      if (campo === 'codigo_postal') {
        // Otro código postal invalida la cotización anterior.
        setOpciones([]);
        setModalidad(null);
      }
    };

  function elegirModalidad(o: OpcionEnvio): void {
    setModalidad(o.modalidad);
    guardarEnvioElegido(dom.codigo_postal.trim().toUpperCase(), o);
  }

  /** Paso 1 → 2 (paso 5 del CU): domicilio completo salvo en el retiro, y una modalidad elegida. */
  function continuarEntrega(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    if (!opcion) {
      setEnvioError('Calculá el envío con tu código postal y elegí una opción.');
      return;
    }
    if (!retiro) {
      const faltan: Partial<Record<keyof typeof dom, string>> = {};
      if (!dom.calle.trim()) faltan.calle = 'Ingresá la calle.';
      if (!dom.numero.trim()) faltan.numero = 'Ingresá el número.';
      if (!dom.localidad.trim()) faltan.localidad = 'Ingresá la localidad.';
      if (!dom.provincia.trim()) faltan.provincia = 'Ingresá la provincia.';
      setErroresDom(faltan);
      const primero = Object.keys(faltan)[0];
      if (primero) {
        document.getElementById(primero)?.focus();
        return;
      }
    }
    setPaso(2);
  }

  function continuarPago(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const err = medio === 'bank_transfer' ? errorComprobante(comprobante) : null;
    setComprobanteError(err);
    if (err) {
      document.getElementById('comprobante')?.focus();
      return;
    }
    setFallo(null);
    setResumenServidor(null);
    setPaso(3);
  }

  const resumenLocal: ResumenImportes | null =
    carrito && opcion
      ? {
          subtotal: carrito.subtotal,
          descuento_total: carrito.descuento_total,
          envio_costo: opcion.costo,
          total: Math.round((carrito.total + opcion.costo) * 100) / 100,
        }
      : null;
  // A7: si el servidor informó importes nuevos, se muestran esos y se confirma contra ellos.
  const resumen = resumenServidor ?? resumenLocal;

  async function confirmar(): Promise<void> {
    if (!resumen || !modalidad) return;
    setFallo(null);
    setConfirmando(true);
    try {
      const r = await api.iniciarCheckout({
        medio_pago: medio,
        modalidad_envio: modalidad,
        ...(retiro
          ? {}
          : {
              codigo_postal: dom.codigo_postal.trim().toUpperCase(),
              domicilio: { ...dom, codigo_postal: dom.codigo_postal.trim().toUpperCase() },
            }),
        total_esperado: resumen.total,
      });
      borrarEnvioElegido();
      avisarCambioCarrito(0); // el carrito se vació al crear la orden
      if (r.init_point) {
        // Paso 7: a la pasarela de Mercado Pago (sale de la SPA y vuelve a /checkout/resultado).
        window.location.href = r.init_point;
        return;
      }
      // A2: transferencia. El comprobante, si se adjuntó, se sube ahora (V51).
      let comprobanteFallo = false;
      if (comprobante) {
        try {
          await api.adjuntarComprobante(r.pedido_id, comprobante);
        } catch {
          comprobanteFallo = true;
        }
      }
      router.replace(`/checkout/resultado?pedido_id=${r.pedido_id}${comprobanteFallo ? '&comprobante=error' : ''}`);
    } catch (err) {
      setConfirmando(false);
      if (err instanceof ApiError) {
        if (err.status === 401) return router.replace('/login?volver=/checkout');
        const p = err.problema;
        if (err.status === 409 && p.type === PROBLEMA_CHECKOUT_SIN_STOCK) {
          setFallo({ tipo: 'sin-stock', mensaje: err.message, juegos: p.juegos ?? [] });
          return;
        }
        if (err.status === 409 && p.type === PROBLEMA_IMPORTES_ACTUALIZADOS && p.resumen) {
          setResumenServidor(p.resumen);
          void cargarCarrito();
          setFallo({ tipo: 'importes', mensaje: err.message });
          return;
        }
        if (err.status === 422 || err.status === 503) {
          setFallo({ tipo: 'error', mensaje: `${err.message} Podés volver a intentarlo.` });
          return;
        }
      }
      setFallo({ tipo: 'error', mensaje: 'No pudimos registrar tu compra y no se descontó nada. Podés volver a intentarlo.' });
    }
  }

  const vacio = carrito !== null && carrito.lineas.length === 0;
  const noDisponibles = carrito?.lineas.filter((l) => !l.disponible) ?? [];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--ancho checkout">
        <p className="eyebrow">Finalizar compra</p>
        <ol className="checkout__pasos" aria-label="Pasos de la compra">
          {PASOS.map((p) => (
            <li key={p.n} aria-current={p.n === paso ? 'step' : undefined} data-hecho={p.n < paso || undefined}>
              <span className="checkout__paso-n" aria-hidden="true">
                {p.n}
              </span>
              {p.titulo}
            </li>
          ))}
        </ol>

        {cargaError ? <Alerta tipo="error">{cargaError}</Alerta> : null}
        {carrito === null && !cargaError ? <EstadoCarga>Cargando tu carrito…</EstadoCarga> : null}

        {vacio ? (
          <Alerta tipo="aviso">
            Tu carrito está vacío. <Link href="/catalogo">Explorá el catálogo</Link>.
          </Alerta>
        ) : null}

        {noDisponibles.length > 0 ? (
          <Alerta tipo="error">
            {noDisponibles.length === 1
              ? `'${noDisponibles[0]!.nombre}' ya no tiene stock suficiente.`
              : `Estos juegos ya no tienen stock suficiente: ${noDisponibles.map((l) => `'${l.nombre}'`).join(', ')}.`}{' '}
            <Link href="/carrito">Ajustá tu carrito</Link> para continuar.
          </Alerta>
        ) : null}

        {carrito && !vacio && noDisponibles.length === 0 ? (
          <div className="checkout__grilla">
            <section aria-labelledby="titulo-paso">
              <h1 id="titulo-paso" ref={titulo} tabIndex={-1} className="checkout__titulo">
                {paso === 1 ? 'Datos de entrega' : paso === 2 ? 'Medio de pago' : 'Revisá tu compra'}
              </h1>

              {paso === 1 ? (
                <form onSubmit={continuarEntrega} noValidate>
                  <div className="checkout__cp">
                    <Campo
                      id="codigo_postal"
                      etiqueta="Código postal"
                      autoComplete="postal-code"
                      placeholder="1856"
                      maxLength={8}
                      required
                      error={envioError ?? undefined}
                      value={dom.codigo_postal}
                      onChange={cambiarDom('codigo_postal')}
                    />
                    <Boton
                      variante="fantasma"
                      type="button"
                      cargando={cotizando}
                      disabled={!dom.codigo_postal}
                      onClick={() => void cotizar(dom.codigo_postal, modalidad ?? undefined)}
                    >
                      Calcular envío
                    </Boton>
                  </div>

                  {opciones.length > 0 ? (
                    <fieldset className="cotizador__opciones" aria-busy={cotizando}>
                      <legend className="campo__label">Modalidad de envío</legend>
                      {opciones.map((o) => (
                        <label key={o.modalidad} className="cotizador__opcion">
                          <input
                            type="radio"
                            name="modalidad_envio"
                            checked={modalidad === o.modalidad}
                            onChange={() => elegirModalidad(o)}
                          />
                          <span className="checkout__opcion-texto">
                            <span>
                              <strong>{o.nombre_servicio}</strong>
                              <span className="juego__meta">
                                {' · '}
                                {o.plazo_estimado_dias === null ? plazoTexto(null) : `llega en ${plazoTexto(o.plazo_estimado_dias)}`}
                                {o.bultos > 1 ? ` · ${o.bultos} bultos` : ''}
                              </span>
                              {o.direccion_retiro ? <span className="juego__meta checkout__retiro">{o.direccion_retiro}</span> : null}
                            </span>
                            <strong>{o.costo === 0 ? 'Sin costo' : precioARS(o.costo)}</strong>
                          </span>
                        </label>
                      ))}
                    </fieldset>
                  ) : null}

                  {!retiro ? (
                    <fieldset className="checkout__domicilio">
                      <legend className="campo__label">Domicilio de entrega</legend>
                      <div className="checkout__fila checkout__fila--calle">
                        <Campo id="calle" etiqueta="Calle" autoComplete="address-line1" required error={erroresDom.calle} value={dom.calle} onChange={cambiarDom('calle')} />
                        <Campo id="numero" etiqueta="Número" required error={erroresDom.numero} value={dom.numero} onChange={cambiarDom('numero')} />
                      </div>
                      <div className="checkout__fila">
                        <Campo id="localidad" etiqueta="Localidad" autoComplete="address-level2" required error={erroresDom.localidad} value={dom.localidad} onChange={cambiarDom('localidad')} />
                        <Campo id="provincia" etiqueta="Provincia" autoComplete="address-level1" required error={erroresDom.provincia} value={dom.provincia} onChange={cambiarDom('provincia')} />
                      </div>
                    </fieldset>
                  ) : null}

                  <div className="checkout__acciones">
                    <Boton type="submit" disabled={!opcion}>
                      Continuar al medio de pago
                    </Boton>
                    <Link href="/carrito">← Volver al carrito</Link>
                  </div>
                </form>
              ) : null}

              {paso === 2 ? (
                <form onSubmit={continuarPago} noValidate>
                  <fieldset className="cotizador__opciones">
                    <legend className="campo__label">¿Cómo querés pagar?</legend>
                    <label className="cotizador__opcion">
                      <input type="radio" name="medio_pago" checked={medio === 'mercado_pago'} onChange={() => setMedio('mercado_pago')} />
                      <span>
                        <strong>Mercado Pago</strong>
                        <span className="juego__meta"> · tarjeta, dinero en cuenta o efectivo, en la pasarela segura de Mercado Pago</span>
                      </span>
                    </label>
                    {transferencia ? (
                      <label className="cotizador__opcion">
                        <input type="radio" name="medio_pago" checked={medio === 'bank_transfer'} onChange={() => setMedio('bank_transfer')} />
                        <span>
                          <strong>Transferencia bancaria</strong>
                          <span className="juego__meta"> · reservamos los juegos {transferencia.vigencia_horas} horas hábiles</span>
                        </span>
                      </label>
                    ) : null}
                  </fieldset>

                  {medio === 'bank_transfer' && transferencia ? (
                    <div className="tarjeta checkout__banco">
                      <h2 className="checkout__subtitulo">Datos para transferir</h2>
                      <DatosBanco datos={transferencia} />
                      <p className="juego__meta">
                        Reservamos el stock durante {transferencia.vigencia_horas} horas hábiles desde que confirmes el pedido.
                      </p>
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
                          aria-invalid={comprobanteError ? true : undefined}
                          aria-describedby={comprobanteError ? 'comprobante-error' : 'comprobante-ayuda'}
                          onChange={(e) => {
                            const archivo = e.target.files?.[0] ?? null;
                            setComprobante(archivo);
                            setComprobanteError(errorComprobante(archivo));
                          }}
                        />
                        {comprobanteError ? (
                          <p id="comprobante-error" className="campo__error" role="alert">
                            {comprobanteError}
                          </p>
                        ) : (
                          <span id="comprobante-ayuda" className="campo__ayuda">
                            PDF, JPG o PNG, hasta {TAMANIO_MAXIMO_COMPROBANTE_MB}&nbsp;MB. También podés subirlo después desde Mis pedidos.
                          </span>
                        )}
                      </div>
                    </div>
                  ) : null}

                  <div className="checkout__acciones">
                    <Boton type="submit">Revisar el resumen</Boton>
                    <Boton variante="fantasma" type="button" onClick={() => setPaso(1)}>
                      Volver a la entrega
                    </Boton>
                  </div>
                </form>
              ) : null}

              {paso === 3 && resumen && opcion ? (
                <div>
                  {fallo?.tipo === 'sin-stock' ? (
                    <Alerta tipo="error">
                      {fallo.mensaje}
                      {fallo.juegos.length > 0 ? (
                        <ul className="checkout__faltantes">
                          {fallo.juegos.map((j) => (
                            <li key={j.nombre}>
                              {j.nombre}: {j.disponible === 0 ? 'sin unidades disponibles' : `quedan ${j.disponible}`}
                            </li>
                          ))}
                        </ul>
                      ) : null}{' '}
                      <Link href="/carrito">Ajustar mi carrito</Link>
                    </Alerta>
                  ) : null}
                  {fallo?.tipo === 'importes' ? <Alerta tipo="aviso">{fallo.mensaje}</Alerta> : null}
                  {fallo?.tipo === 'error' ? <Alerta tipo="error">{fallo.mensaje}</Alerta> : null}

                  <ul className="checkout__lineas">
                    {carrito.lineas.map((l) => (
                      <li key={l.juego_id}>
                        <span>
                          <strong>{l.nombre}</strong>
                          {l.editorial ? <span className="juego__meta"> · {l.editorial}</span> : null}
                          <span className="juego__meta checkout__detalle-linea">
                            {l.cantidad} × {precioARS(l.precio_unitario)}
                            {l.descuento_pct > 0 ? ` (−${l.descuento_pct}% por volumen)` : ''}
                          </span>
                        </span>
                        <span className="checkout__importe">{precioARS(l.subtotal)}</span>
                      </li>
                    ))}
                  </ul>

                  <dl className="datos-lista checkout__entrega">
                    <dt>Entrega</dt>
                    <dd>
                      {opcion.nombre_servicio}
                      {retiro ? ` · ${opcion.direccion_retiro ?? ''}` : ` · ${dom.calle} ${dom.numero}, ${dom.localidad}, ${dom.provincia} (${dom.codigo_postal.trim().toUpperCase()})`}
                    </dd>
                    <dt>Pago</dt>
                    <dd>
                      {medio === 'mercado_pago' ? 'Mercado Pago' : 'Transferencia bancaria'}
                      {medio === 'bank_transfer' && comprobante ? ` · comprobante: ${comprobante.name}` : ''}
                    </dd>
                  </dl>

                  <div className="checkout__acciones">
                    <Boton onClick={() => void confirmar()} cargando={confirmando} disabled={fallo?.tipo === 'sin-stock'}>
                      {medio === 'mercado_pago' ? 'Confirmar y Pagar' : 'Confirmar Pedido por Transferencia'}
                    </Boton>
                    <Boton variante="fantasma" type="button" onClick={() => setPaso(2)} disabled={confirmando}>
                      Volver al medio de pago
                    </Boton>
                  </div>
                </div>
              ) : null}
            </section>

            <aside className="carrito__resumen" aria-labelledby="resumen-titulo">
              <h2 id="resumen-titulo" className="carrito__resumen-titulo">
                Tu compra
              </h2>
              <dl className="carrito__totales" aria-live="polite">
                <div>
                  <dt>Subtotal</dt>
                  <dd>{precioARS(resumen?.subtotal ?? carrito.subtotal)}</dd>
                </div>
                {(resumen?.descuento_total ?? carrito.descuento_total) > 0 ? (
                  <div>
                    <dt>Descuento por volumen</dt>
                    <dd>−{precioARS(resumen?.descuento_total ?? carrito.descuento_total)}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>Envío</dt>
                  <dd>{resumen ? (resumen.envio_costo === 0 ? 'Sin costo' : precioARS(resumen.envio_costo)) : 'A calcular'}</dd>
                </div>
                <div className="carrito__total">
                  <dt>Total</dt>
                  <dd>{precioARS(resumen?.total ?? carrito.total)}</dd>
                </div>
              </dl>
            </aside>
          </div>
        ) : null}
      </main>
    </>
  );
}
