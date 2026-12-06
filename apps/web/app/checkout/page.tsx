'use client';

import { type ChangeEvent, type FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, EstadoCarga } from '@/components/ui';
import { precioARS, SiteNav } from '@/components/site-nav';
import { api, ApiError, type ModalidadEnvio, type OpcionEnvio } from '@/lib/api';
import {
  codigoPostalValido,
  guardarEnvioElegido,
  interpretarFalloEnvio,
  leerEnvioElegido,
  MENSAJE_CP_INVALIDO,
  plazoTexto,
} from '@/lib/envio';

type EstadoEnvio = 'inactivo' | 'calculando' | 'ok' | 'error';

export default function CheckoutPage() {
  const router = useRouter();
  const [datos, setDatos] = useState({
    calle: '',
    numero: '',
    codigo_postal: '',
    provincia: '',
    localidad: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  // CU-11: opciones de envío cotizadas contra el código postal ingresado.
  const [envioEstado, setEnvioEstado] = useState<EstadoEnvio>('inactivo');
  const [envioError, setEnvioError] = useState<string | null>(null);
  const [opciones, setOpciones] = useState<OpcionEnvio[]>([]);
  const [modalidad, setModalidad] = useState<ModalidadEnvio | null>(null);

  const set =
    (campo: keyof typeof datos) =>
    (e: ChangeEvent<HTMLInputElement>): void => {
      setDatos((d) => ({ ...d, [campo]: e.target.value }));
      if (campo === 'codigo_postal') {
        // Un código postal distinto invalida la cotización anterior (A9: evita cobrar el envío
        // calculado para otra dirección).
        setEnvioEstado('inactivo');
        setOpciones([]);
        setModalidad(null);
      }
    };

  /** CU-11 desde el checkout: cotiza con el carrito de la cuenta; `preferida` retoma la elección del carrito. */
  async function calcularEnvio(cp: string = datos.codigo_postal, preferida?: ModalidadEnvio): Promise<void> {
    setEnvioError(null);
    if (!codigoPostalValido(cp)) {
      setEnvioError(MENSAJE_CP_INVALIDO); // A1
      return;
    }
    setEnvioEstado('calculando');
    try {
      const carrito = await api.verCarrito();
      if (carrito.lineas.length === 0) {
        setEnvioError('Tu carrito está vacío.');
        setEnvioEstado('error');
        return;
      }
      const r = await api.calcularEnvio(
        cp.trim().toUpperCase(),
        carrito.lineas.map((l) => ({ product_id: l.juego_id, quantity: l.cantidad })),
      );
      setOpciones(r.opciones);
      // La que se eligió en el carrito, si sigue disponible; si no, la más económica (ya viene primera).
      const elegida = r.opciones.find((o) => o.modalidad === preferida) ?? r.opciones[0] ?? null;
      setModalidad(elegida?.modalidad ?? null);
      if (elegida) guardarEnvioElegido(cp.trim().toUpperCase(), elegida);
      setEnvioEstado('ok');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return router.replace('/login?volver=/checkout');
      setEnvioError(interpretarFalloEnvio(err).mensaje);
      setEnvioEstado('error');
    }
  }

  // CU-11 paso 9 → CU-12: si en el carrito ya se calculó y se eligió el envío, se precarga (el servidor lo
  // vuelve a calcular al confirmar, RN-11.2).
  useEffect(() => {
    const elegido = leerEnvioElegido();
    if (!elegido) return;
    setDatos((d) => ({ ...d, codigo_postal: elegido.codigo_postal }));
    void calcularEnvio(elegido.codigo_postal, elegido.modalidad);
  }, []);

  async function iniciar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!modalidad) return;
    setError(null);
    setCargando(true);
    try {
      const r = await api.iniciarCheckout({
        modalidad_envio: modalidad,
        codigo_postal: datos.codigo_postal,
        domicilio: {
          calle: datos.calle,
          numero: datos.numero,
          codigo_postal: datos.codigo_postal,
          provincia: datos.provincia,
          localidad: datos.localidad,
        },
      });
      // Redirect real a Mercado Pago (Checkout Pro): sale de la SPA, MP nos devuelve a
      // /checkout/resultado según back_urls (CU-12).
      window.location.href = r.init_point;
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) return router.replace('/login?volver=/checkout');
        if (err.status === 403) setError('No tenés permiso para comprar en este contexto.');
        else if (err.status === 409) setError('Ya tenés un pago en curso para este carrito.');
        else if (err.status === 422) setError('Tu carrito está vacío o alguna línea no tiene stock.');
        else if (err.status === 503) setError('El medio de pago no está disponible ahora. Probá en unos minutos.');
        else setError('No pudimos iniciar el checkout. Probá de nuevo.');
      } else {
        setError('No pudimos conectar. Revisá tu conexión.');
      }
      setCargando(false);
    }
  }

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.2rem', maxWidth: '640px' }}>
        <p className="eyebrow">Checkout</p>

        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 0.8rem' }}>
          Datos de envío
        </h1>
        <form onSubmit={iniciar} noValidate>
              {error ? <Alerta tipo="error">{error}</Alerta> : null}
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.9rem' }}>
                <Campo id="calle" etiqueta="Calle" required value={datos.calle} onChange={set('calle')} />
                <Campo id="numero" etiqueta="Número" required value={datos.numero} onChange={set('numero')} />
              </div>
              <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-end' }}>
                <div style={{ flex: 1 }}>
                  <Campo
                    id="codigo_postal"
                    etiqueta="Código postal"
                    required
                    placeholder="1856"
                    error={envioError ?? undefined}
                    value={datos.codigo_postal}
                    onChange={set('codigo_postal')}
                  />
                </div>
                <Boton
                  variante="fantasma"
                  type="button"
                  cargando={envioEstado === 'calculando'}
                  onClick={() => void calcularEnvio()}
                  disabled={!datos.codigo_postal}
                  style={{ marginBottom: '1rem' }}
                >
                  Calcular envío
                </Boton>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.9rem' }}>
                <Campo id="localidad" etiqueta="Localidad" required value={datos.localidad} onChange={set('localidad')} />
                <Campo id="provincia" etiqueta="Provincia" required value={datos.provincia} onChange={set('provincia')} />
              </div>

              {envioEstado === 'calculando' ? <EstadoCarga>Buscando opciones de envío…</EstadoCarga> : null}

              {envioEstado === 'ok' && opciones.length > 0 ? (
                <div className="campo">
                  <span className="campo__label">Elegí una opción de envío</span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    {opciones.map((o) => (
                      <label
                        key={o.modalidad}
                        className="tarjeta"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.8rem',
                          padding: '0.85rem 1.1rem',
                          cursor: 'pointer',
                          borderColor: modalidad === o.modalidad ? 'var(--marca)' : undefined,
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                          <input
                            type="radio"
                            name="modalidad_envio"
                            checked={modalidad === o.modalidad}
                            onChange={() => setModalidad(o.modalidad)}
                          />
                          <span>
                            <strong>{o.nombre_servicio}</strong>
                            <br />
                            <span style={{ fontSize: '0.85rem', color: 'var(--tinta-suave)' }}>
                              Llega en {plazoTexto(o.plazo_estimado_dias)}
                              {o.bultos > 1 ? ` · ${o.bultos} bultos` : ''}
                              {o.tracking_disponible ? ' · con seguimiento' : ''}
                            </span>
                          </span>
                        </span>
                        <strong>{precioARS(o.costo)}</strong>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              <button
                className="boton boton--primario boton--bloque"
                type="submit"
                disabled={cargando || !modalidad}
                style={{ marginTop: '1.2rem' }}
              >
                {cargando ? 'Creando pedido…' : 'Continuar al pago'}
              </button>
              <p style={{ textAlign: 'center', margin: '0.9rem 0 0' }}>
                <Link href="/carrito">← Volver al carrito</Link>
              </p>
        </form>
      </main>
    </>
  );
}
