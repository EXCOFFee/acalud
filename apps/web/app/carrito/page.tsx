'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alerta, Boton, EstadoCarga, EstadoError, EstadoVacio, IconoCarrito, Insignia, useToast } from '@/components/ui';
import { BotonFavorito } from '@/components/favorito-boton';
import { CotizadorEnvio } from '@/components/cotizador-envio';
import { precioARS, SiteNav } from '@/components/site-nav';
import { TileProducto } from '@/components/tile-producto';
import { api, type CarritoView, type FavoritoResumen, type LineaCarrito, type OpcionEnvio } from '@/lib/api';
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
  const [envio, setEnvio] = useState<OpcionEnvio | null>(null); // CU-11 paso 9: modalidad elegida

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
  // CU-11: se cotiza lo que se puede comprar; un cambio en el carrito recalcula la tarifa (A5).
  const itemsEnvio = useMemo(
    () => (carrito?.lineas ?? []).filter((l) => l.disponible).map((l) => ({ product_id: l.juego_id, quantity: l.cantidad })),
    [carrito],
  );

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--ancho" style={{ paddingTop: '2.2rem' }}>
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
              <CotizadorEnvio items={itemsEnvio} seleccionable onElegida={setEnvio} />
              {envio ? (
                // Paso 9: Total estimado = subtotal − descuentos + envío
                <dl className="carrito__totales">
                  <div>
                    <dt>Envío ({envio.nombre_servicio})</dt>
                    <dd>{precioARS(envio.costo)}</dd>
                  </div>
                  <div className="carrito__total">
                    <dt>Total estimado</dt>
                    <dd>{precioARS(carrito.total + envio.costo)}</dd>
                  </div>
                </dl>
              ) : (
                <p className="juego__meta">El envío no está incluido en el total: calculalo con tu código postal.</p>
              )}

              {anonimo ? (
                // CU-10 A1 / CU-12 A1: texto literal del CU; el carrito se conserva y se suma al iniciar sesión
                <div className="carrito__cta">
                  <p className="juego__meta">Iniciá sesión o creá tu cuenta para completar tu compra; conservamos los productos de tu carrito.</p>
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
