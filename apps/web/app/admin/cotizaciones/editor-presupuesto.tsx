'use client';

import { type FormEvent, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, GrupoOpciones, Insignia, Selector } from '@/components/ui';
import { precioARS } from '@/components/site-nav';
import {
  api,
  ApiError,
  type CotizacionAdminDetalle,
  type PresupuestoInput,
  type ProductoAdminResumen,
  PROBLEMA_FLOTA_INSUFICIENTE,
} from '@/lib/api';
import { CICLOS, ESTADOS, fechaCalendario, fechaHora, hoyArgentina } from './formato';

interface Linea {
  producto_id: string;
  cantidad: string;
}

const MAX_NOTAS = 2000;

/**
 * Abre un PDF en otra pestaña. La pestaña se abre en el mismo clic (antes del `await`): si se
 * abriera después, el navegador la bloquearía como ventana emergente. Si igual la bloquea, se
 * navega en la pestaña actual.
 */
async function abrirPdf(obtener: () => Promise<string | Blob>): Promise<void> {
  const ventana = window.open('', '_blank');
  if (ventana) ventana.opener = null;
  try {
    const r = await obtener();
    const url = typeof r === 'string' ? r : URL.createObjectURL(r);
    if (typeof r !== 'string') setTimeout(() => URL.revokeObjectURL(url), 60_000);
    if (ventana) ventana.location.href = url;
    else window.location.assign(url);
  } catch (e) {
    ventana?.close();
    throw e;
  }
}

/** CU-33 (v2) · Editor del Presupuesto Formal (pasos 4–12, A2–A7). */
export function EditorPresupuesto({
  cotizacionId,
  onVolver,
  onAbrir,
}: {
  cotizacionId: string;
  onVolver: () => void;
  onAbrir: (id: string) => void;
}) {
  const router = useRouter();
  const idTitulo = useId();
  const [detalle, setDetalle] = useState<CotizacionAdminDetalle | null>(null);
  const [catalogo, setCatalogo] = useState<ProductoAdminResumen[]>([]);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'no-existe'>('cargando');

  const [lineas, setLineas] = useState<Linea[]>([]);
  const [ciclo, setCiclo] = useState<string[]>([]);
  const [jornadas, setJornadas] = useState('0');
  const [precio, setPrecio] = useState('');
  const [validaHasta, setValidaHasta] = useState('');
  const [notas, setNotas] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [previsualizando, setPrevisualizando] = useState(false);
  const [confirmarFlota, setConfirmarFlota] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string | null>(null);
  const [foto, setFoto] = useState('');
  const [confirmarSalida, setConfirmarSalida] = useState(false);

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/login?volver=/admin/cotizaciones?id=${cotizacionId}`); // sesión expirada
        return true;
      }
      return false;
    },
    [router, cotizacionId],
  );

  const cargar = useCallback(async (): Promise<void> => {
    try {
      const d = await api.verCotizacionAdmin(cotizacionId);
      setDetalle(d);
      setLineas(d.items.map((i) => ({ producto_id: i.producto_id, cantidad: String(i.cantidad) })));
      setCiclo([d.ciclo]);
      setJornadas(String(d.jornadas));
      setPrecio(d.precio === null ? '' : String(d.precio));
      setValidaHasta(d.valida_hasta ?? '');
      setNotas(d.notas ?? '');
      setFoto(
        JSON.stringify([
          d.items.map((i) => ({ producto_id: i.producto_id, cantidad: String(i.cantidad) })),
          [d.ciclo],
          String(d.jornadas),
          d.precio === null ? '' : String(d.precio),
          d.valida_hasta ?? '',
          d.notas ?? '',
        ]),
      );
      setEstado('ok');
    } catch (err) {
      if (alExpirar(err)) return;
      setEstado(err instanceof ApiError && err.status === 404 ? 'no-existe' : 'error');
    }
  }, [cotizacionId, alExpirar]);

  useEffect(() => {
    void cargar();
    // Juegos activos para agregar a la composición (paso 5).
    void api
      .listarProductosAdmin({ estado: 'activo', pagina: 1, tamanio: 100 })
      .then((r) => setCatalogo(r.datos))
      .catch(() => undefined);
  }, [cargar]);

  const editable = detalle?.estado === 'requested' || detalle?.estado === 'sent';
  // Cambios sin emitir: se avisa antes de perderlos (Web Interface Guidelines).
  const sucio = editable && estado === 'ok' && JSON.stringify([lineas, ciclo, jornadas, precio, validaHasta, notas]) !== foto;

  useEffect(() => {
    if (!sucio) return;
    const avisar = (e: BeforeUnloadEvent): void => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [sucio]);

  const volver = (): void => (sucio ? setConfirmarSalida(true) : onVolver());

  // Paso 5 / A2: semáforo por línea con lo que se conoce de la flota (los juegos recién agregados
  // no tienen dato hasta emitir; el servidor revalida igual).
  const disponibles = useMemo(() => new Map(detalle?.items.map((i) => [i.producto_id, i]) ?? []), [detalle]);
  const titulo = (id: string): string =>
    disponibles.get(id)?.titulo ?? catalogo.find((p) => p.id === id)?.titulo ?? 'Juego';

  function validar(): string | null {
    // Paso 8 / A6.
    const conJuego = lineas.filter((l) => l.producto_id);
    if (conJuego.length === 0) return 'Agregá al menos un juego al presupuesto.';
    if (conJuego.some((l) => !(Number(l.cantidad) > 0) || !Number.isInteger(Number(l.cantidad)))) return 'Cada juego debe tener una cantidad mayor a 0.';
    if (new Set(conJuego.map((l) => l.producto_id)).size !== conJuego.length) return 'Un juego no puede repetirse en el presupuesto.';
    if (conJuego.some((l) => disponibles.get(l.producto_id)?.activo === false)) {
      return `Quitá los juegos inactivos: ${conJuego.filter((l) => disponibles.get(l.producto_id)?.activo === false).map((l) => titulo(l.producto_id)).join(', ')}.`;
    }
    if (ciclo.length === 0) return 'Elegí el ciclo de facturación (mensual o anual).';
    if (!Number.isInteger(Number(jornadas)) || Number(jornadas) < 0) return 'Las jornadas deben ser un número entero mayor o igual a 0.';
    if (precio.trim() === '' || !(Number(precio) >= 0)) return 'Ingresá el importe acordado (un monto mayor o igual a 0).';
    if (!/^\d+(\.\d{1,2})?$/.test(precio.trim())) return 'El importe admite como máximo dos decimales.';
    if (validaHasta === '') return 'Ingresá la fecha de validez del presupuesto.';
    if (validaHasta < hoyArgentina()) return 'La fecha de validez debe ser igual o posterior a hoy.';
    return null;
  }

  const datos = (confirmar = false): PresupuestoInput => ({
    ciclo: ciclo[0] as 'monthly' | 'annual',
    jornadas: Number(jornadas),
    precio: Number(precio),
    valida_hasta: validaHasta,
    notas: notas.trim() || null,
    items: lineas.filter((l) => l.producto_id).map((l) => ({ producto_id: l.producto_id, cantidad: Number(l.cantidad) })),
    confirmar_flota_insuficiente: confirmar,
  });

  async function previsualizar(): Promise<void> {
    const e = validar();
    if (e) {
      setError(e);
      return;
    }
    setError(null);
    setPrevisualizando(true);
    try {
      await abrirPdf(() => api.previsualizarPresupuesto(cotizacionId, datos()));
    } catch (err) {
      if (!alExpirar(err)) setError(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos generar la vista previa.') : 'No pudimos conectar.');
    } finally {
      setPrevisualizando(false);
    }
  }

  async function emitir(confirmar: boolean): Promise<void> {
    const e = validar();
    if (e) {
      setError(e);
      return;
    }
    setEnviando(true);
    setError(null);
    setConfirmarFlota(null);
    try {
      const r = await api.emitirPresupuesto(cotizacionId, datos(confirmar));
      // Paso 12, texto del CU.
      setExito(`Presupuesto Formal #${r.numero} emitido y enviado a ${r.institucion} (vigente hasta ${fechaCalendario(r.valida_hasta)}).`);
      await cargar();
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (alExpirar(err)) return;
      if (err instanceof ApiError && err.problema.type === PROBLEMA_FLOTA_INSUFICIENTE) {
        setConfirmarFlota(err.problema.detail ?? 'No hay suficientes ejemplares en depósito.'); // A2
      } else if (err instanceof ApiError && err.status === 409) {
        setError(err.problema.detail ?? 'La cotización ya no puede modificarse.'); // A5
        await cargar();
      } else {
        // A6 / A7: se conserva lo cargado para reintentar.
        setError(err instanceof ApiError ? (err.problema.detail ?? 'Revisá los datos del presupuesto.') : 'No pudimos conectar. Intentá nuevamente.');
      }
    } finally {
      setEnviando(false);
    }
  }

  async function rechazar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (motivo.trim() === '') {
      setErrorMotivo('Ingresá el motivo del rechazo.');
      return;
    }
    try {
      const r = await api.rechazarCotizacionAdmin(cotizacionId, motivo.trim());
      setRechazando(false);
      setExito(`La solicitud #${r.numero} quedó rechazada. Le avisamos al Encargado con el motivo.`);
      await cargar();
    } catch (err) {
      if (!alExpirar(err)) setErrorMotivo(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos rechazar la solicitud.') : 'No pudimos conectar.');
    }
  }

  async function duplicar(): Promise<void> {
    try {
      const r = await api.duplicarCotizacionAdmin(cotizacionId);
      setExito(null);
      onAbrir(r.cotizacion_id); // A5: queda abierta la nueva, lista para cotizar
    } catch (err) {
      if (!alExpirar(err)) setError(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos duplicar la cotización.') : 'No pudimos conectar.');
    }
  }

  async function descargar(): Promise<void> {
    try {
      await abrirPdf(() => api.pdfCotizacionAdmin(cotizacionId).then((r) => r.url));
    } catch (err) {
      if (!alExpirar(err)) setError('No pudimos abrir el PDF. Intentá nuevamente.');
    }
  }

  if (estado === 'cargando') return <EstadoCarga>Cargando la cotización…</EstadoCarga>;
  if (estado === 'error') return <EstadoError titulo="No pudimos cargar la cotización" />;
  if (estado === 'no-existe' || detalle === null) {
    return (
      <>
        <Alerta tipo="aviso">La cotización no existe.</Alerta>
        <Boton variante="fantasma" onClick={onVolver}>
          Volver a la bandeja
        </Boton>
      </>
    );
  }

  const inst = detalle.institucion;
  const st = ESTADOS[detalle.estado];

  return (
    <section aria-labelledby={idTitulo}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <h2 id={idTitulo} style={{ fontSize: '1.4rem', margin: 0 }}>
          Cotización #{detalle.numero} <Insignia variante={st.variante}>{st.etiqueta}</Insignia>
        </h2>
        <Boton variante="fantasma" onClick={volver}>
          Volver a la bandeja
        </Boton>
      </div>
      <p className="campo__ayuda">Solicitada el {fechaHora(detalle.solicitada_en)}</p>

      {exito ? (
        <Alerta tipo="ok">
          {exito}{' '}
          {detalle.tiene_pdf ? (
            <Boton variante="fantasma" onClick={() => void descargar()}>
              Descargar el PDF
            </Boton>
          ) : null}
        </Alerta>
      ) : null}

      {!editable ? (
        <Alerta tipo="aviso">
          Esta cotización está {st.etiqueta.toLowerCase()} y no puede modificarse. Se muestra en modo de solo lectura.
        </Alerta>
      ) : null}

      <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 20rem), 1fr))', margin: '1rem 0' }}>
        {/* Paso 5: datos institucionales de solo lectura. */}
        <div className="tarjeta">
          <h3 style={{ fontSize: '1.05rem', margin: '0 0 0.5rem' }}>Institución</h3>
          <dl className="datos-lista">
            <dt>Razón social</dt>
            <dd>{inst.razon_social}</dd>
            <dt>CUIT</dt>
            <dd>{inst.cuit}</dd>
            <dt>Gestión</dt>
            <dd>{inst.tipo_gestion === 'estatal' ? 'Estatal' : inst.tipo_gestion === 'privada' ? 'Privada' : 'Sin declarar'}</dd>
            <dt>Niveles</dt>
            <dd>{inst.niveles.join(', ') || 'Sin niveles'}</dd>
            <dt>Domicilio</dt>
            <dd>{inst.domicilio ?? 'Sin cargar'}</dd>
            <dt>Correo institucional</dt>
            <dd>{inst.email}</dd>
            <dt>Encargado solicitante</dt>
            <dd>{[detalle.encargado.nombre, detalle.encargado.email].filter(Boolean).join(' · ') || 'Sin datos'}</dd>
            <dt>Entidad de facturación / Cooperadora</dt>
            <dd>{inst.entidad_facturacion ?? 'No declarada'}</dd>
          </dl>
        </div>
        <div className="tarjeta">
          <h3 style={{ fontSize: '1.05rem', margin: '0 0 0.5rem' }}>Paquete base de referencia</h3>
          {detalle.paquete_base ? (
            <>
              <p style={{ margin: '0 0 0.3rem' }}>
                <strong>{detalle.paquete_base.nombre}</strong>
              </p>
              <p style={{ margin: 0 }}>
                Orientativo: {precioARS(detalle.paquete_base.precio_mensual_orientativo)}/mes o {precioARS(detalle.paquete_base.precio_anual_orientativo)}/año ·{' '}
                {detalle.paquete_base.jornadas_incluidas} jornada(s)
              </p>
              <p className="campo__ayuda">Solo como guía interna: ajustar acá no modifica el paquete maestro (RN-33.2).</p>
            </>
          ) : (
            <p style={{ margin: 0 }}>La escuela armó una composición a medida.</p>
          )}
          {detalle.tiene_pdf ? (
            <Boton variante="fantasma" onClick={() => void descargar()}>
              Descargar el PDF emitido
            </Boton>
          ) : null}
          {detalle.estado === 'expired' ? (
            <div style={{ marginTop: '0.6rem' }}>
              <Boton variante="primario" onClick={() => void duplicar()}>
                Duplicar como nueva cotización
              </Boton>
            </div>
          ) : null}
        </div>
      </div>

      {error ? <Alerta tipo="error">{error}</Alerta> : null}

      <form
        noValidate
        aria-labelledby={idTitulo}
        onSubmit={(e) => {
          e.preventDefault();
          void emitir(false);
        }}
      >
        <fieldset className="grupo-opciones" disabled={!editable}>
          <legend style={{ fontSize: '1.15rem', fontWeight: 700 }}>Composición de juegos en comodato</legend>
          <p className="campo__ayuda" style={{ marginTop: 0 }}>
            &laquo;En depósito&raquo; cuenta los ejemplares intactos disponibles. Es informativo: emitir no reserva flota.
          </p>
          {lineas.map((l, i) => {
            const info = disponibles.get(l.producto_id);
            const faltan = info ? Number(l.cantidad) - info.disponibles_deposito : 0;
            return (
              <div key={i} className="linea-presupuesto">
                {info ? (
                  <div className="linea-presupuesto__juego">
                    <span id={`juego_${i}`}>
                      {info.titulo}
                      {info.sku ? <span className="campo__ayuda"> · SKU {info.sku}</span> : null}
                    </span>
                    {!info.activo ? <Insignia variante="off">Inactivo</Insignia> : null}
                  </div>
                ) : (
                  <Selector id={`juego_${i}`} etiqueta={`Juego ${i + 1}`} value={l.producto_id} onChange={(e) => setLineas((ls) => ls.map((x, j) => (j === i ? { ...x, producto_id: e.target.value } : x)))}>
                    <option value="">Elegí un juego activo</option>
                    {catalogo.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.titulo}
                        {p.sku ? ` · ${p.sku}` : ''}
                      </option>
                    ))}
                  </Selector>
                )}
                <Campo
                  id={`cantidad_${i}`}
                  etiqueta={info ? `Cantidad de ${info.titulo}` : 'Cantidad'}
                  type="number"
                  min={1}
                  inputMode="numeric"
                  value={l.cantidad}
                  onChange={(e) => setLineas((ls) => ls.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)))}
                />
                <div className="linea-presupuesto__flota">
                  {info ? (
                    <>
                      <span>
                        En depósito: <strong>{info.disponibles_deposito}</strong> · Stock minorista: {info.stock_minorista}
                      </span>
                      {faltan > 0 ? <Insignia variante="off">Faltan {faltan}</Insignia> : <Insignia variante="ok">Alcanza</Insignia>}
                    </>
                  ) : (
                    <span className="campo__ayuda">La disponibilidad se revisa al emitir.</span>
                  )}
                </div>
                <div>
                  <Boton variante="fantasma" aria-label={`Quitar ${info?.titulo ?? `juego ${i + 1}`}`} onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}>
                    Quitar
                  </Boton>
                </div>
              </div>
            );
          })}
          <div>
            <Boton variante="fantasma" onClick={() => setLineas((ls) => [...ls, { producto_id: '', cantidad: '1' }])}>
              Agregar juego
            </Boton>
          </div>
        </fieldset>

        <fieldset className="grupo-opciones" disabled={!editable}>
          <legend style={{ fontSize: '1.15rem', fontWeight: 700 }}>Condiciones económicas y operativas</legend>
          <GrupoOpciones
            id="ciclo"
            leyenda="Ciclo de facturación"
            tipo="radio"
            requerido
            opciones={[
              { valor: 'monthly', etiqueta: CICLOS.monthly },
              { valor: 'annual', etiqueta: CICLOS.annual },
            ]}
            valores={ciclo}
            onChange={setCiclo}
          />
          <div className="grilla-campos">
            <Campo id="jornadas" name="jornadas" etiqueta="Jornadas especiales incluidas *" type="number" min={0} inputMode="numeric" value={jornadas} onChange={(e) => setJornadas(e.target.value)} />
            <Campo
              id="precio"
              name="precio"
              etiqueta={`Importe acordado por ${ciclo[0] === 'annual' ? 'año' : 'mes'} (ARS) *`}
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={precio}
              onChange={(e) => setPrecio(e.target.value)}
            />
            <Campo id="valida_hasta" name="valida_hasta" etiqueta="Válido hasta *" type="date" min={hoyArgentina()} value={validaHasta} onChange={(e) => setValidaHasta(e.target.value)} />
          </div>
          <div className="campo">
            <label className="campo__label" htmlFor="notas">
              Notas, descuentos y condiciones particulares (opcional)
            </label>
            <textarea id="notas" name="notas" className="campo__input" rows={4} maxLength={MAX_NOTAS} value={notas} onChange={(e) => setNotas(e.target.value)} aria-describedby="notas_ayuda" />
            <span id="notas_ayuda" className="campo__ayuda">
              Se imprimen en el PDF como observaciones. {notas.length}/{MAX_NOTAS}
            </span>
          </div>
        </fieldset>

        {editable ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginTop: '1rem' }}>
            <Boton variante="primario" type="submit" cargando={enviando}>
              {detalle.estado === 'sent' ? 'Emitir versión actualizada' : 'Emitir y Enviar Presupuesto Formal'}
            </Boton>
            <Boton variante="fantasma" cargando={previsualizando} onClick={() => void previsualizar()}>
              Previsualizar PDF
            </Boton>
            {detalle.estado === 'requested' ? (
              <Boton
                variante="peligro"
                onClick={() => {
                  setMotivo('');
                  setErrorMotivo(null);
                  setRechazando(true);
                }}
              >
                Rechazar Solicitud
              </Boton>
            ) : null}
          </div>
        ) : null}
      </form>

      {/* A2: advertencia no bloqueante, pide confirmación explícita. */}
      <Dialogo
        abierto={confirmarFlota !== null}
        onCerrar={() => setConfirmarFlota(null)}
        titulo="Flota insuficiente en depósito"
        acciones={
          <>
            <Boton variante="fantasma" autoFocus onClick={() => setConfirmarFlota(null)}>
              Revisar cantidades
            </Boton>
            <Boton variante="primario" cargando={enviando} onClick={() => void emitir(true)}>
              Emitir igual
            </Boton>
          </>
        }
      >
        <p>{confirmarFlota}</p>
        <p className="campo__ayuda">Acalud puede abastecerse o reasignar stock antes de activar la suscripción.</p>
      </Dialogo>

      <Dialogo
        abierto={confirmarSalida}
        onCerrar={() => setConfirmarSalida(false)}
        titulo="¿Salir sin emitir?"
        acciones={
          <>
            <Boton variante="fantasma" autoFocus onClick={() => setConfirmarSalida(false)}>
              Seguir editando
            </Boton>
            <Boton variante="peligro" onClick={onVolver}>
              Descartar cambios
            </Boton>
          </>
        }
      >
        <p>Los ajustes de este presupuesto todavía no se emitieron. Si salís ahora, se pierden.</p>
      </Dialogo>

      {/* A4: rechazo con motivo obligatorio. */}
      <Dialogo abierto={rechazando} onCerrar={() => setRechazando(false)} titulo={`Rechazar la solicitud #${detalle.numero}`}>
        <form noValidate onSubmit={(e) => void rechazar(e)}>
          <div className="campo">
            <label className="campo__label" htmlFor="motivo">
              Motivo *
            </label>
            <textarea
              id="motivo"
              name="motivo"
              className="campo__input"
              rows={3}
              maxLength={MAX_NOTAS}
              required
              autoFocus
              aria-invalid={errorMotivo !== null}
              aria-describedby="motivo_ayuda"
              value={motivo}
              onChange={(e) => {
                setMotivo(e.target.value);
                setErrorMotivo(null);
              }}
            />
            <span id="motivo_ayuda" className={errorMotivo ? 'campo__error' : 'campo__ayuda'}>
              {errorMotivo ?? 'Se le envía al Encargado, por ejemplo: fuera de la zona de cobertura logística.'}
            </span>
          </div>
          <div className="dialogo__acciones">
            <Boton variante="fantasma" type="button" onClick={() => setRechazando(false)}>
              Cancelar
            </Boton>
            <Boton variante="peligro" type="submit">
              Rechazar Solicitud
            </Boton>
          </div>
        </form>
      </Dialogo>
    </section>
  );
}
