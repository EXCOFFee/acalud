'use client';

import { type FormEvent, useCallback, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { Alerta, Boton, EstadoCarga, EstadoError, EstadoVacio, IconoCarrito, Insignia, useToast } from '@/components/ui';
import { BotonFavorito } from '@/components/favorito-boton';
import { precioARS, SiteNav } from '@/components/site-nav';
import { TileProducto } from '@/components/tile-producto';
import { api, ApiError, type CarritoView, type FavoritoResumen, type LineaCarrito, type OpcionEnvio } from '@/lib/api';
import {
  type FalloCarrito,
  fijarCantidad,
  interpretarFallo,
  MENSAJE_CANTIDAD_INVALIDA,
  quitarDelCarrito,
  verCarrito,
} from '@/lib/carrito';

const VACIO = 'Tu carrito está vacío';

/** Copia del registro sin la clave dada (para limpiar fallos y borradores de una línea). */
function sin<T>(registro: Record<string, T>, clave: string): Record<string, T> {
  return Object.fromEntries(Object.entries(registro).filter(([k]) => k !== clave));
}

/** CU-10 (v2) · Carrito unificado: juegos propios y de editoriales aliadas, con descuento por volumen. */
export default function CarritoPage() {
  const uid = useId();
  const { notificar } = useToast();
  const [carrito, setCarrito] = useState<CarritoView | null>(null);
  const [anonimo, setAnonimo] = useState(false);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [fallos, setFallos] = useState<Record<string, FalloCarrito>>({});
  const [borradores, setBorradores] = useState<Record<string, string>>({});
  const [favoritos, setFavoritos] = useState<FavoritoResumen[]>([]);

  const cargar = useCallback(() => {
    setEstado('cargando');
    verCarrito()
      .then((r) => {
        setCarrito(r.carrito);
        setAnonimo(r.anonimo);
        setEstado('ok');
        // A3 sugiere guardar en favoritos: solo hace falta saber cuáles ya lo están (con sesión).
        if (!r.anonimo) api.misFavoritos().then(setFavoritos).catch(() => undefined);
      })
      .catch(() => setEstado('error'));
  }, []);

  useEffect(cargar, [cargar]);

  /** Ejecuta una operación sobre una línea; si falla, deja el carrito como estaba y explica el motivo. */
  async function operar(juegoId: string, fn: () => Promise<{ carrito: CarritoView; anonimo: boolean }>): Promise<void> {
    setOcupado(juegoId);
    setFallos((f) => sin(f, juegoId));
    try {
      const r = await fn();
      setCarrito(r.carrito);
      setAnonimo(r.anonimo);
      setBorradores((b) => sin(b, juegoId));
    } catch (err) {
      setFallos((f) => ({ ...f, [juegoId]: interpretarFallo(err) }));
    } finally {
      setOcupado(null);
    }
  }

  const cambiar = (l: LineaCarrito, cantidad: number): Promise<void> => operar(l.juego_id, () => fijarCantidad(l.juego_id, cantidad));
  const eliminar = (l: LineaCarrito): Promise<void> =>
    operar(l.juego_id, async () => {
      const r = await quitarDelCarrito(l.juego_id);
      notificar(`Quitaste «${l.nombre}» del carrito.`, 'ok');
      return r;
    });

  /** A6: se valida en pantalla antes de enviar nada. */
  function confirmarBorrador(l: LineaCarrito): void {
    const texto = borradores[l.juego_id];
    if (texto === undefined) return;
    const n = Number(texto);
    if (texto.trim() === '' || !Number.isInteger(n) || n < 1) {
      setFallos((f) => ({ ...f, [l.juego_id]: { tipo: 'invalido', mensaje: MENSAJE_CANTIDAD_INVALIDA } }));
      return;
    }
    if (n === l.cantidad) {
      setBorradores((b) => sin(b, l.juego_id));
      return;
    }
    void cambiar(l, n);
  }

  const descartarFallo = (id: string): void => setFallos((f) => sin(f, id));

  const favoritoDe = (id: string): string | null => favoritos.find((f) => f.tipo === 'product' && f.item_id === id)?.id ?? null;
  const alCambiarFavorito = (l: LineaCarrito) => (favoritoId: string | null) =>
    setFavoritos((actual) => {
      const resto = actual.filter((f) => !(f.tipo === 'product' && f.item_id === l.juego_id));
      return favoritoId === null ? resto : [...resto, { id: favoritoId, tipo: 'product', item_id: l.juego_id, titulo: l.nombre, creado_en: '' }];
    });

  const hayNoDisponibles = carrito?.lineas.some((l) => !l.disponible) ?? false;

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Carrito</p>
        <h1 style={{ fontSize: 'clamp(1.8rem, 5vw, 2.6rem)', margin: '0.3rem 0 1rem' }}>Tu carrito</h1>

        {estado === 'cargando' ? <EstadoCarga>Cargando tu carrito…</EstadoCarga> : null}
        {estado === 'error' ? (
          <EstadoError
            titulo="No pudimos cargar tu carrito"
            accion={
              <Boton variante="primario" onClick={cargar}>
                Reintentar
              </Boton>
            }
          />
        ) : null}

        {estado === 'ok' && carrito && carrito.lineas.length === 0 ? (
          <EstadoVacio
            icono={<IconoCarrito size={40} />}
            titulo={VACIO}
            accion={
              <Boton variante="primario" href="/catalogo">
                Explorar el catálogo
              </Boton>
            }
          />
        ) : null}

        {estado === 'ok' && carrito && carrito.lineas.length > 0 ? (
          <div className="carrito">
            <ul className="carrito__lista">
              {carrito.lineas.map((l) => {
                const fallo = fallos[l.juego_id];
                const ocupada = ocupado === l.juego_id;
                const idCantidad = `${uid}-${l.juego_id}`;
                return (
                  <li key={l.juego_id} className="carrito__item" aria-busy={ocupada}>
                    {l.imagen_url ? (
                      <img className="carrito__img" src={l.imagen_url} alt="" loading="lazy" />
                    ) : (
                      <div className="thumb carrito__img">
                        <TileProducto semilla={l.juego_id} />
                      </div>
                    )}

                    <div className="carrito__datos">
                      <Link className="juego__nombre" href={`/catalogo/juego?id=${l.juego_id}`}>
                        {l.nombre}
                      </Link>
                      {l.editorial ? <p className="juego__meta">{l.editorial}</p> : null}

                      <p className="carrito__precio">
                        {l.descuento_pct > 0 ? (
                          <>
                            <span className="visually-hidden">Precio original </span>
                            <s>{precioARS(l.precio_lista)}</s>{' '}
                            <span className="visually-hidden">Precio con descuento </span>
                          </>
                        ) : null}
                        <strong>{precioARS(l.precio_unitario)}</strong> c/u
                      </p>

                      {l.descuento_pct > 0 ? (
                        <p>
                          <Insignia variante="ok">{`${l.descuento_pct}% OFF por volumen aplicado`}</Insignia>{' '}
                          <span className="juego__meta">Ahorrás {precioARS(l.ahorro)}</span>
                        </p>
                      ) : l.aviso_volumen ? (
                        <p className="juego__meta">{l.aviso_volumen}</p>
                      ) : null}

                      {!l.disponible ? (
                        <p>
                          <Insignia variante="off">
                            {l.stock_disponible > 0 ? `Solo quedan ${l.stock_disponible} disponibles` : 'No disponible actualmente'}
                          </Insignia>
                        </p>
                      ) : null}
                    </div>

                    <div className="carrito__acciones">
                      <div className="carrito__cantidad" role="group" aria-label={`Cantidad de ${l.nombre}`}>
                        <button
                          className="boton boton--fantasma"
                          type="button"
                          aria-label={`Restar una unidad de ${l.nombre}`}
                          disabled={ocupada || l.cantidad <= 1}
                          onClick={() => cambiar(l, l.cantidad - 1)}
                        >
                          −
                        </button>
                        <label className="visually-hidden" htmlFor={idCantidad}>
                          Cantidad de {l.nombre}
                        </label>
                        <input
                          id={idCantidad}
                          type="number"
                          inputMode="numeric"
                          min={1}
                          value={borradores[l.juego_id] ?? String(l.cantidad)}
                          disabled={ocupada}
                          aria-invalid={fallo?.tipo === 'invalido' ? true : undefined}
                          aria-describedby={fallo ? `${idCantidad}-aviso` : undefined}
                          onChange={(e) => setBorradores((b) => ({ ...b, [l.juego_id]: e.target.value }))}
                          onBlur={() => confirmarBorrador(l)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              confirmarBorrador(l);
                            }
                          }}
                        />
                        <button
                          className="boton boton--fantasma"
                          type="button"
                          aria-label={`Sumar una unidad de ${l.nombre}`}
                          disabled={ocupada}
                          onClick={() => cambiar(l, l.cantidad + 1)}
                        >
                          +
                        </button>
                      </div>
                      <strong className="carrito__subtotal">
                        <span className="visually-hidden">Subtotal </span>
                        {precioARS(l.subtotal)}
                      </strong>
                      <Boton variante="fantasma" disabled={ocupada} onClick={() => eliminar(l)} aria-label={`Eliminar ${l.nombre} del carrito`}>
                        Eliminar
                      </Boton>
                    </div>

                    {fallo ? (
                      <div className="carrito__fallo" id={`${idCantidad}-aviso`}>
                        <Alerta tipo={fallo.tipo === 'error' ? 'error' : 'aviso'}>{fallo.mensaje}</Alerta>
                        {fallo.tipo === 'stock-insuficiente' ? (
                          <div className="carrito__fallo-acciones">
                            {/* A2: ajustar al máximo disponible o dejar la cantidad como está */}
                            <Boton onClick={() => cambiar(l, fallo.disponible)} disabled={fallo.disponible < 1}>
                              {`Ajustar a ${fallo.disponible}`}
                            </Boton>
                            <Boton variante="fantasma" onClick={() => descartarFallo(l.juego_id)}>
                              Mantener {l.cantidad}
                            </Boton>
                          </div>
                        ) : null}
                        {fallo.tipo === 'sin-stock' && !anonimo ? (
                          // A3: sin stock, se sugiere guardarlo en favoritos
                          <div className="carrito__fallo-acciones">
                            <BotonFavorito tipo="producto" itemId={l.juego_id} favoritoId={favoritoDe(l.juego_id)} onCambio={alCambiarFavorito(l)} />
                            <span className="juego__meta">Guardalo en favoritos para volver a verlo cuando haya stock.</span>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>

            <aside className="carrito__resumen" aria-labelledby={`${uid}-resumen`}>
              <h2 id={`${uid}-resumen`} className="carrito__resumen-titulo">
                Resumen
              </h2>
              <dl className="carrito__totales">
                <div>
                  <dt>Subtotal</dt>
                  <dd>{precioARS(carrito.subtotal)}</dd>
                </div>
                <div>
                  <dt>Descuentos por volumen aplicados</dt>
                  <dd>{carrito.descuento_total > 0 ? `− ${precioARS(carrito.descuento_total)}` : precioARS(0)}</dd>
                </div>
                <div className="carrito__total">
                  <dt>Total parcial</dt>
                  <dd>{precioARS(carrito.total)}</dd>
                </div>
              </dl>
              <p className="juego__meta">El envío se calcula aparte y no está incluido en el total.</p>

              <CalcularEnvio carrito={carrito} />

              {anonimo ? (
                // A1: para finalizar la compra hay que iniciar sesión o registrarse; el carrito se conserva
                <div className="carrito__cta">
                  <p className="juego__meta">Iniciá sesión o creá tu cuenta para finalizar la compra. Tu carrito se conserva.</p>
                  <Boton bloque href="/login?volver=/checkout">
                    Iniciar sesión para finalizar
                  </Boton>
                  <Boton bloque variante="fantasma" href="/registro?volver=/checkout">
                    Crear cuenta
                  </Boton>
                </div>
              ) : (
                <div className="carrito__cta">
                  <Boton bloque href="/checkout" disabled={hayNoDisponibles}>
                    Finalizar compra
                  </Boton>
                  {hayNoDisponibles ? <p className="juego__meta">Ajustá o quitá los juegos sin stock antes de continuar.</p> : null}
                </div>
              )}
              <Boton bloque variante="fantasma" href="/catalogo">
                Seguir explorando
              </Boton>
            </aside>
          </div>
        ) : null}
      </main>
    </>
  );
}

/** Acceso directo a "Calcular Envío" (CU-11): sirve también sin sesión y no guarda nada. */
function CalcularEnvio({ carrito }: { carrito: CarritoView }) {
  const uid = useId();
  const [cp, setCp] = useState('');
  const [opciones, setOpciones] = useState<OpcionEnvio[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cotizando, setCotizando] = useState(false);

  async function calcular(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    setOpciones(null);
    if (!/^\d{4}$/.test(cp.trim())) {
      setError('Ingresá un código postal de 4 números.');
      return;
    }
    setCotizando(true);
    try {
      const items = carrito.lineas.filter((l) => l.disponible).map((l) => ({ product_id: l.juego_id, quantity: l.cantidad }));
      setOpciones((await api.calcularEnvio(cp.trim(), items)).opciones);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 422 ? err.message : 'No pudimos calcular el envío. Probá de nuevo.');
    } finally {
      setCotizando(false);
    }
  }

  return (
    <details className="ficha__envio">
      <summary>Calcular envío</summary>
      <form onSubmit={calcular} noValidate>
        <label htmlFor={`${uid}-cp`}>Código postal</label>
        <div className="ficha__envio-fila">
          <input
            id={`${uid}-cp`}
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={4}
            value={cp}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setCp(e.target.value)}
          />
          <Boton type="submit" variante="fantasma" cargando={cotizando}>
            Calcular
          </Boton>
        </div>
      </form>
      {error ? <Alerta tipo="error">{error}</Alerta> : null}
      {opciones ? (
        <ul className="ficha__opciones-envio">
          {opciones.map((o) => (
            <li key={o.modalidad}>
              <strong>{o.nombre_servicio}</strong> · {precioARS(o.costo)} · {o.plazo_estimado_dias} días
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
