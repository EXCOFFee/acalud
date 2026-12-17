'use client';

import { type ComponentType, useCallback, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Alerta,
  Boton,
  Dialogo,
  EstadoCarga,
  EstadoError,
  IconoEdad,
  IconoPaquete,
  IconoPesa,
  IconoReloj,
  IconoUsuarios,
  Insignia,
  useToast,
} from '@/components/ui';
import { BotonFavorito } from '@/components/favorito-boton';
import { CotizadorEnvio } from '@/components/cotizador-envio';
import { TapaJuego } from '@/components/tapa-juego';
import { Estrellas, TarjetaJuego } from '@/components/tarjeta-juego';
import { FormularioResena } from '@/components/formulario-resena';
import { precioARS, SiteNav } from '@/components/site-nav';
import {
  api,
  ApiError,
  type FavoritoResumen,
  type JuegoDetalle,
  type JuegoResumen,
  type MotivoReporte,
  type ResenaPublica,
} from '@/lib/api';
import {
  agregarAlCarrito as agregarJuego,
  type FalloCarrito,
  fijarCantidad,
  interpretarFallo,
  MENSAJE_CANTIDAD_INVALIDA,
} from '@/lib/carrito';
import { normalizarCantidad } from '@/lib/cantidad';
import { MOTIVOS_REPORTE, NO_DISPONIBLE, promedioTexto, rango, resenasTexto, SIN_STOCK } from '../formato';

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });

/** CU-07 (v2) · Ficha Pedagógica y Técnica (paso 7), A3 sin stock, A4 no disponible, A5 reportar reseña. */
export default function FichaJuegoPage() {
  const router = useRouter();
  const uid = useId();
  const { notificar } = useToast();
  const [juegoId, setJuegoId] = useState<string | null>(null);
  const [juego, setJuego] = useState<JuegoDetalle | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'no-disponible'>('cargando');
  const [similares, setSimilares] = useState<JuegoResumen[]>([]);
  const [favoritos, setFavoritos] = useState<FavoritoResumen[]>([]);

  // V143: el texto del campo va aparte del número confirmado, así se puede borrar y reescribir libre.
  const [cantidad, setCantidad] = useState(1);
  const [cantidadTexto, setCantidadTexto] = useState('1');
  const [ajusteStock, setAjusteStock] = useState<number | null>(null);
  const [agregando, setAgregando] = useState(false);
  const [errorCarrito, setErrorCarrito] = useState<FalloCarrito | null>(null);

  const [resenas, setResenas] = useState<ResenaPublica[]>([]);
  const [totalResenas, setTotalResenas] = useState(0);
  const [paginaResenas, setPaginaResenas] = useState(1);
  const [cargandoResenas, setCargandoResenas] = useState(false);

  const [reportando, setReportando] = useState<ResenaPublica | null>(null);
  const [motivo, setMotivo] = useState<MotivoReporte | null>(null);
  const [detalle, setDetalle] = useState('');
  const [errorReporte, setErrorReporte] = useState<string | null>(null);
  const [enviandoReporte, setEnviandoReporte] = useState(false);

  const cargar = useCallback((id: string) => {
    setEstado('cargando');
    api
      .verJuego(id)
      .then((j) => {
        setJuego(j);
        setEstado('ok');
        return api.verResenasJuego(id, 1).then((r) => {
          setResenas(r.datos);
          setTotalResenas(r.paginacion.total);
          setPaginaResenas(1);
        });
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 404) {
          setEstado('no-disponible'); // A4
          api.verJuegosSimilares(id).then((r) => setSimilares(r.datos)).catch(() => setSimilares([]));
        } else {
          setEstado((e) => (e === 'ok' ? e : 'error'));
        }
      });
  }, []);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('id') ?? '';
    setJuegoId(id);
    cargar(id === '' ? 'sin-id' : id);
    api.favoritosSiHaySesion().then(setFavoritos).catch(() => setFavoritos([]));
  }, [cargar]);

  const favoritoDe = (id: string) => favoritos.find((f) => f.tipo === 'product' && f.item_id === id)?.id ?? null;
  const alCambiarFavorito = (id: string, nombre: string) => (favoritoId: string | null) =>
    setFavoritos((actual) => {
      const resto = actual.filter((f) => !(f.tipo === 'product' && f.item_id === id));
      return favoritoId === null ? resto : [...resto, { id: favoritoId, tipo: 'product', item_id: id, titulo: nombre, creado_en: '' }];
    });

  const volverALaFicha = () => `/login?volver=${encodeURIComponent(`/catalogo/juego?id=${juegoId ?? ''}`)}`;

  /** CU-10 pasos 1–9. Sin sesión el carrito queda en el navegador (A1); no se pide iniciar sesión acá. */
  /** V143: valida lo escrito recién al salir del campo, con Enter o al agregar (no en cada tecla). */
  function confirmarCantidad(): number {
    const { valor, ajustada } = normalizarCantidad(cantidadTexto, juego?.stock ?? 1);
    setCantidad(valor);
    setCantidadTexto(String(valor));
    setAjusteStock(ajustada ? valor : null);
    return valor;
  }

  async function agregarAlCarrito(): Promise<void> {
    if (!juego) return;
    const cantidad = confirmarCantidad();
    if (!Number.isInteger(cantidad) || cantidad < 1) {
      setErrorCarrito({ tipo: 'invalido', mensaje: MENSAJE_CANTIDAD_INVALIDA }); // A6
      return;
    }
    setAgregando(true);
    setErrorCarrito(null);
    try {
      await agregarJuego(juego.id, cantidad);
      notificar('Agregado al carrito.', 'ok');
    } catch (err) {
      setErrorCarrito(interpretarFallo(err));
    } finally {
      setAgregando(false);
    }
  }

  /** A2: dejar el carrito en el máximo que se puede comprar. */
  async function ajustarAlMaximo(disponible: number): Promise<void> {
    if (!juego) return;
    setAgregando(true);
    try {
      await fijarCantidad(juego.id, disponible);
      setErrorCarrito(null);
      notificar(`Ajustamos tu carrito a ${disponible} unidad(es).`, 'ok');
    } catch (err) {
      setErrorCarrito(interpretarFallo(err));
    } finally {
      setAgregando(false);
    }
  }

  async function masResenas(): Promise<void> {
    if (!juego) return;
    setCargandoResenas(true);
    try {
      const r = await api.verResenasJuego(juego.id, paginaResenas + 1);
      setResenas((actual) => [...actual, ...r.datos]);
      setPaginaResenas((p) => p + 1);
      setTotalResenas(r.paginacion.total);
    } catch {
      notificar('No pudimos cargar más reseñas. Probá de nuevo.', 'error');
    } finally {
      setCargandoResenas(false);
    }
  }

  function abrirReporte(r: ResenaPublica): void {
    setReportando(r);
    setMotivo(null);
    setDetalle('');
    setErrorReporte(null);
  }

  /** CU-15: tras publicar o editar, se recarga promedio y lista sin volver a mostrar el esqueleto de la ficha. */
  async function refrescarResenas(): Promise<void> {
    if (!juegoId) return;
    try {
      const [j, r] = await Promise.all([api.verJuego(juegoId), api.verResenasJuego(juegoId, 1)]);
      setJuego(j);
      setResenas(r.datos);
      setTotalResenas(r.paginacion.total);
      setPaginaResenas(1);
    } catch {
      /* se conserva lo que ya estaba en pantalla */
    }
  }

  const marcarReportada = (id: string) => setResenas((actual) => actual.map((x) => (x.id === id ? { ...x, reportada_por_mi: true } : x)));

  async function enviarReporte(): Promise<void> {
    if (!reportando) return;
    if (motivo === null) {
      setErrorReporte('Elegí un motivo.');
      return;
    }
    if (motivo === 'otro' && detalle.trim() === '') {
      setErrorReporte('Contanos brevemente qué problema tiene la reseña.');
      return;
    }
    setEnviandoReporte(true);
    setErrorReporte(null);
    try {
      const r = await api.reportarResena(reportando.id, motivo, detalle.trim() || undefined);
      marcarReportada(reportando.id);
      setReportando(null);
      notificar(r.mensaje, 'ok');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(volverALaFicha());
      } else if (err instanceof ApiError && err.status === 409) {
        marcarReportada(reportando.id);
        setReportando(null);
        notificar(err.message, 'info');
      } else {
        setErrorReporte(err instanceof ApiError && err.status === 422 ? err.message : 'No pudimos enviar el reporte. Probá de nuevo.');
      }
    } finally {
      setEnviandoReporte(false);
    }
  }

  // V130: cada dato técnico lleva su ícono (decorativo: el rótulo ya dice qué es).
  const datosTecnicos: [string, string | null, ComponentType<{ size?: number }>][] = juego
    ? [
        ['Edad', rango(juego.edad_min, juego.edad_max, 'años'), IconoEdad],
        ['Jugadores', rango(juego.jugadores_min, juego.jugadores_max, 'jugadores'), IconoUsuarios],
        ['Duración estimada', juego.duracion_minutos !== null ? `${juego.duracion_minutos} minutos` : null, IconoReloj],
        ['Peso', juego.peso_gramos !== null ? `${juego.peso_gramos.toLocaleString('es-AR')} g` : null, IconoPesa],
        [
          'Dimensiones',
          juego.dimensiones_cm ? `${juego.dimensiones_cm.largo} × ${juego.dimensiones_cm.ancho} × ${juego.dimensiones_cm.alto} cm` : null,
          IconoPaquete,
        ],
      ]
    : [];
  const maxDistribucion = juego ? Math.max(1, ...juego.calificacion.distribucion.map((d) => d.cantidad)) : 1;

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--ancho" style={{ paddingTop: '2rem' }}>
        <Link href="/catalogo" style={{ fontSize: '0.9rem' }}>
          ← Volver al catálogo
        </Link>

        {estado === 'cargando' ? <EstadoCarga>Cargando el juego…</EstadoCarga> : null}
        {estado === 'error' ? (
          <EstadoError
            titulo="No pudimos cargar el catálogo en este momento"
            accion={<Boton onClick={() => juegoId !== null && cargar(juegoId || 'sin-id')}>Reintentar</Boton>}
          />
        ) : null}

        {estado === 'no-disponible' ? (
          <section className="no-disponible" aria-labelledby={`${uid}-nd`}>
            <h1 id={`${uid}-nd`}>{NO_DISPONIBLE}</h1>
            <p>
              Puede que lo hayamos dado de baja o que el enlace esté incompleto. <Link href="/catalogo">Volver a la tienda</Link>
            </p>
            {similares.length > 0 ? (
              <>
                <h2>Te pueden interesar</h2>
                <ul className="catalogo-grid catalogo-grid--lista">
                  {similares.map((j) => (
                    <li key={j.id}>
                      <TarjetaJuego juego={j} nivelTitulo="h3" favoritoId={favoritoDe(j.id)} onFavorito={alCambiarFavorito(j.id, j.nombre)} />
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        ) : null}

        {estado === 'ok' && juego ? (
          <article className="ficha-juego" aria-labelledby={`${uid}-titulo`}>
            {/* Bloque comercial (RN-07: compra unificada, sin enlaces a tiendas externas) */}
            <section className="ficha">
              {juego.imagen_url ? (
                <div className="thumb thumb--imagen">
                  <img src={juego.imagen_url} alt={`Caja del juego ${juego.nombre}`} />
                </div>
              ) : (
                <div className="thumb">
                  <TapaJuego semilla={juego.id} materias={juego.materias.map((m) => m.nombre)} />
                </div>
              )}

              <div>
                {juego.editorial ? (
                  <p className="ficha__editorial">
                    <Link href={`/editoriales?id=${juego.editorial.id}`}>{juego.editorial.nombre}</Link>
                  </p>
                ) : null}
                <div className="ficha__titulo">
                  <h1 id={`${uid}-titulo`}>{juego.nombre}</h1>
                  <BotonFavorito tipo="producto" itemId={juego.id} favoritoId={favoritoDe(juego.id)} onCambio={alCambiarFavorito(juego.id, juego.nombre)} />
                </div>
                {juego.sku ? <p className="juego__meta">SKU {juego.sku}</p> : null}
                <p>
                  <a href="#resenas">
                    <Estrellas promedio={juego.calificacion.promedio} cantidad={juego.calificacion.cantidad} />
                  </a>
                </p>

                {/* V130: el bloque de compra, en orden: precio, descuento, stock, cantidad y envío. */}
                <div className="ficha__compra-bloque">
                  <p className="ficha__precio">{precioARS(juego.precio)}</p>
                  {juego.descuento_volumen ? (
                    <p className="ficha__descuento">
                      <Insignia variante="marca">Descuento por volumen</Insignia> Llevando {juego.descuento_volumen.cantidad_minima} o más unidades, cada una
                      tiene {juego.descuento_volumen.descuento_pct}% de descuento.
                    </p>
                  ) : null}

                  <p>
                    {juego.stock > 0 ? (
                      <Insignia variante="ok">Disponible · {juego.stock === 1 ? 'queda 1 unidad' : `${juego.stock} unidades`}</Insignia>
                    ) : (
                      <Insignia variante="off">{SIN_STOCK}</Insignia>
                    )}
                  </p>

                  <div className="ficha__compra">
                    <label htmlFor={`${uid}-cantidad`}>Cantidad</label>
                    <input
                      id={`${uid}-cantidad`}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={Math.max(1, juego.stock)}
                      value={cantidadTexto}
                      disabled={juego.stock === 0}
                      aria-describedby={ajusteStock !== null ? `${uid}-ajuste` : undefined}
                      onChange={(e) => {
                        setCantidadTexto(e.target.value);
                        setAjusteStock(null);
                      }}
                      onBlur={confirmarCantidad}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          confirmarCantidad();
                        }
                      }}
                    />
                    {/* A3: sin stock no se puede agregar al carrito; favoritos y la consulta siguen disponibles */}
                    <Boton onClick={agregarAlCarrito} cargando={agregando} disabled={juego.stock === 0}>
                      {juego.stock === 0 ? SIN_STOCK : 'Agregar al Carrito'}
                    </Boton>
                  </div>
                  {/* V143: región viva siempre montada, para que el lector de pantalla anuncie el ajuste al stock. */}
                  <p className="ficha__ajuste" id={`${uid}-ajuste`} role="status">
                    {ajusteStock === null
                      ? ''
                      : `Hay ${ajusteStock === 1 ? '1 unidad disponible' : `${ajusteStock} unidades disponibles`}; ajustamos la cantidad.`}
                  </p>
                  {errorCarrito ? (
                    <div style={{ marginTop: '0.7rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <Alerta tipo={errorCarrito.tipo === 'error' ? 'error' : 'aviso'}>{errorCarrito.mensaje}</Alerta>
                      {errorCarrito.tipo === 'stock-insuficiente' ? (
                        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                          <Boton onClick={() => ajustarAlMaximo(errorCarrito.disponible)} cargando={agregando} disabled={errorCarrito.disponible < 1}>
                            {`Ajustar a ${errorCarrito.disponible}`}
                          </Boton>
                          <Boton variante="fantasma" onClick={() => setErrorCarrito(null)}>
                            Mantener lo que tengo
                          </Boton>
                        </div>
                      ) : null}
                      {errorCarrito.tipo === 'sin-stock' ? (
                        <p className="juego__meta" style={{ margin: 0 }}>
                          Guardalo en favoritos con el corazón de arriba para volver a verlo cuando haya stock.
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  <CotizadorEnvio items={[{ product_id: juego.id, quantity: cantidad }]} />
                </div>
              </div>
            </section>

            {/* Bloque de curaduría pedagógica */}
            <section className="ficha-seccion" aria-labelledby={`${uid}-pedagogia`}>
              <h2 id={`${uid}-pedagogia`}>Propuesta pedagógica</h2>
              {juego.descripcion ? <p>{juego.descripcion}</p> : null}
              {juego.resumen_pedagogico ? (
                <>
                  <h3>Resumen didáctico</h3>
                  <p>{juego.resumen_pedagogico}</p>
                </>
              ) : null}
              {juego.plan_continuidad ? (
                <>
                  <h3>Sugerencias para el Plan de Continuidad Pedagógica</h3>
                  <p>{juego.plan_continuidad}</p>
                </>
              ) : null}
              {juego.tutorial_url ? (
                <p>
                  <a href={juego.tutorial_url} target="_blank" rel="noopener noreferrer">
                    Ver el video tutorial<span className="visually-hidden"> (se abre en otra pestaña)</span>
                  </a>
                </p>
              ) : null}
              <dl className="ficha-etiquetas">
                {juego.niveles.length > 0 ? (
                  <div>
                    <dt>Niveles educativos</dt>
                    <dd>{juego.niveles.map((n) => n.nombre).join(', ')}</dd>
                  </div>
                ) : null}
                {juego.materias.length > 0 ? (
                  <div>
                    <dt>Materias / áreas</dt>
                    <dd>{juego.materias.map((n) => n.nombre).join(', ')}</dd>
                  </div>
                ) : null}
                {juego.habilidades.length > 0 ? (
                  <div>
                    <dt>Habilidades blandas</dt>
                    <dd>
                      <ul className="ficha-habilidades">
                        {juego.habilidades.map((h) => (
                          <li key={h.id}>
                            <strong>{h.nombre}</strong>
                            {h.descripcion ? `: ${h.descripcion}` : null}
                          </li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                ) : null}
              </dl>
            </section>

            {/* Bloque técnico */}
            {datosTecnicos.some(([, v]) => v !== null) ? (
              <section className="ficha-seccion" aria-labelledby={`${uid}-tecnica`}>
                <h2 id={`${uid}-tecnica`}>Ficha técnica</h2>
                <dl className="ficha-tecnica">
                  {datosTecnicos
                    .filter((d): d is [string, string, ComponentType<{ size?: number }>] => d[1] !== null)
                    .map(([k, v, Icono]) => (
                      <div key={k} className="ficha-tecnica__dato">
                        <dt>
                          <span className="ficha-tecnica__icono">
                            <Icono size={22} />
                          </span>
                          {k}
                        </dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                </dl>
              </section>
            ) : null}

            {/* Bloque de comunidad: reseñas verificadas (RN-07.2) */}
            <section id="resenas" className="ficha-seccion" aria-labelledby={`${uid}-resenas`}>
              <h2 id={`${uid}-resenas`}>Reseñas verificadas</h2>
              <FormularioResena juegoId={juego.id} onCambio={() => void refrescarResenas()} />
              {juego.calificacion.promedio === null ? (
                <p>Todavía no hay reseñas de este juego.</p>
              ) : (
                <div className="resumen-resenas">
                  <p className="resumen-resenas__promedio">
                    <span aria-hidden="true">★</span> {promedioTexto(juego.calificacion.promedio)}
                    <span className="visually-hidden"> de 5</span>
                    <span className="juego__meta"> · {resenasTexto(juego.calificacion.cantidad)}</span>
                  </p>
                  <ul className="distribucion" aria-label="Distribución de calificaciones">
                    {juego.calificacion.distribucion.map((d) => (
                      <li key={d.estrellas}>
                        <span>{d.estrellas === 1 ? '1 estrella' : `${d.estrellas} estrellas`}</span>
                        <span className="distribucion__barra" aria-hidden="true">
                          <span style={{ width: `${(d.cantidad / maxDistribucion) * 100}%` }} />
                        </span>
                        <span className="distribucion__n">{d.cantidad}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {resenas.length > 0 ? (
                <ul className="lista-resenas">
                  {resenas.map((r) => (
                    <li key={r.id}>
                      <article className="resena" aria-label={`Reseña de ${r.autor}`}>
                        <header className="resena__cabecera">
                          <strong>{r.autor}</strong>
                          <span className="juego__meta">
                            Aplicado en {r.nivel} · <time dateTime={r.fecha}>{fecha(r.fecha)}</time>
                          </span>
                        </header>
                        <p className="resena__insignias">
                          {r.aval_institucional ? <Insignia variante="marca">Aval Institucional · {r.aval_institucional}</Insignia> : null}
                          <Insignia variante="neutra">{r.verificacion === 'compra_verificada' ? 'Compra Verificada' : 'Uso en Ludoteca Escolar'}</Insignia>
                          <span className="estrellas">
                            <span aria-hidden="true">{'★'.repeat(r.calificacion)}{'☆'.repeat(5 - r.calificacion)}</span>
                            <span className="visually-hidden">{r.calificacion} de 5 estrellas</span>
                          </span>
                        </p>
                        <p>{r.comentario}</p>
                        <footer>
                          {r.reportada_por_mi ? (
                            <span className="juego__meta">Reportaste esta reseña</span>
                          ) : (
                            <button type="button" className="boton-texto" onClick={() => abrirReporte(r)}>
                              Reportar<span className="visually-hidden"> la reseña de {r.autor}</span>
                            </button>
                          )}
                        </footer>
                      </article>
                    </li>
                  ))}
                </ul>
              ) : null}
              {resenas.length < totalResenas ? (
                <Boton variante="fantasma" onClick={masResenas} cargando={cargandoResenas}>
                  Ver más reseñas
                </Boton>
              ) : null}
            </section>
          </article>
        ) : null}
      </main>

      <Dialogo
        abierto={reportando !== null}
        onCerrar={() => setReportando(null)}
        titulo="Reportar reseña"
        acciones={
          <>
            <Boton variante="fantasma" onClick={() => setReportando(null)}>
              Cancelar
            </Boton>
            <Boton onClick={enviarReporte} cargando={enviandoReporte}>
              Enviar reporte
            </Boton>
          </>
        }
      >
        <p>La reseña sigue visible hasta que un administrador la revise.</p>
        <fieldset className="grupo-radios">
          <legend>¿Qué problema tiene?</legend>
          {MOTIVOS_REPORTE.map((m) => (
            <label key={m.valor}>
              <input type="radio" name={`${uid}-motivo`} value={m.valor} checked={motivo === m.valor} onChange={() => setMotivo(m.valor)} />
              {m.etiqueta}
            </label>
          ))}
        </fieldset>
        <div className="campo">
          <label htmlFor={`${uid}-detalle`}>Detalle {motivo === 'otro' ? '(obligatorio)' : '(opcional)'}</label>
          <textarea id={`${uid}-detalle`} rows={3} maxLength={300} value={detalle} onChange={(e) => setDetalle(e.target.value)} />
        </div>
        {errorReporte ? (
          <p className="campo__error" role="alert">
            {errorReporte}
          </p>
        ) : null}
      </Dialogo>
    </>
  );
}
