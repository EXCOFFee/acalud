'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, Insignia, Tabla, type ColumnaTabla } from '@/components/ui';
import { precioARS } from '@/components/site-nav';
import { api, ApiError, type FichaOrdenAdmin } from '@/lib/api';
import { abrirPdf, fechaHora } from '@/lib/cotizaciones';
import { ESTADOS_ORDEN, HITOS, MEDIOS } from './estados';

type Linea = FichaOrdenAdmin['lineas'][number];
type Confirmable = 'confirmar_pago' | 'preparar' | 'entregar';
const TRACKING_RE = /^[A-Za-z0-9]+$/;

/** Paso 7 / RN-32.2 (mismas reglas que el servidor). */
function validarTracking(c: string): string | null {
  const t = c.trim();
  if (!t) return 'Ingresá el código de seguimiento.';
  if (t.length > 120) return 'El código de seguimiento admite hasta 120 caracteres.';
  if (!TRACKING_RE.test(t)) return 'El código de seguimiento solo admite letras y números, sin espacios ni símbolos.';
  return null;
}

const CONFIRMAR: Record<Confirmable, { boton: string; titulo: string; texto: string; exito: (n: string) => string }> = {
  confirmar_pago: {
    boton: 'Confirmar Pago Recibido',
    titulo: 'Confirmar el pago recibido',
    texto: 'Verificaste la acreditación de la transferencia en la cuenta bancaria. La orden pasa a Pagada y le avisamos al comprador.',
    exito: (n) => `Pago de la orden ${n} confirmado. Le avisamos al comprador.`,
  },
  preparar: {
    boton: 'Iniciar Preparación',
    titulo: 'Iniciar la preparación',
    texto: 'La orden pasa a En preparación y le avisamos al comprador.',
    exito: (n) => `Orden ${n} en preparación.`,
  },
  entregar: {
    boton: 'Marcar como Entregado',
    titulo: 'Marcar como entregada',
    texto: 'La orden queda cerrada como Entregada y le avisamos al comprador.',
    exito: (n) => `Orden ${n} marcada como Entregada.`,
  },
};

const columnasLinea: ColumnaTabla<Linea>[] = [
  { clave: 'sku', encabezado: 'SKU', render: (l) => <span translate="no">{l.sku ?? '—'}</span> },
  { clave: 'titulo', encabezado: 'Título', ajustar: true, render: (l) => l.titulo },
  { clave: 'cantidad', encabezado: 'Cant.', alinear: 'derecha', render: (l) => l.cantidad },
  { clave: 'precio', encabezado: 'Precio unitario', alinear: 'derecha', render: (l) => precioARS(l.precio_unitario) },
  { clave: 'descuento', encabezado: 'Desc. por volumen', alinear: 'derecha', render: (l) => (l.descuento_pct > 0 ? `${l.descuento_pct} %` : '—') },
  { clave: 'subtotal', encabezado: 'Subtotal', alinear: 'derecha', render: (l) => precioARS(l.subtotal) },
];

/** CU-32 pasos 5–10, A3–A7 · Ficha de la orden con sus acciones según el estado. */
export function FichaOrden({ id, onCerrar, onCambio }: { id: string; onCerrar: () => void; onCambio: () => void }) {
  const [f, setF] = useState<FichaOrdenAdmin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [confirmando, setConfirmando] = useState<Confirmable | null>(null);
  const [tracking, setTracking] = useState('');
  const [errTracking, setErrTracking] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [errMotivo, setErrMotivo] = useState<string | null>(null);

  const cargar = useCallback(async (): Promise<void> => {
    try {
      setF(await api.verOrdenAdmin(id));
    } catch {
      setError('No pudimos abrir la orden.');
    }
  }, [id]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  /** A7 / A8: el servidor rechazó (estado cambiado, transición inválida o falla): se informa y se refresca. */
  async function fallo(err: unknown, porDefecto: string): Promise<void> {
    if (err instanceof ApiError && err.status === 401) {
      window.location.assign('/login?volver=/admin/ordenes');
      return;
    }
    setError(err instanceof ApiError ? (err.problema.detail ?? porDefecto) : 'No pudimos conectar. No se modificó nada: podés reintentar.');
    await cargar();
    onCambio();
  }

  async function ejecutar(accion: Confirmable): Promise<void> {
    if (!f) return;
    setEnviando(true);
    setError(null);
    try {
      await api.avanzarOrdenAdmin(id, accion);
      setConfirmando(null);
      setExito(CONFIRMAR[accion].exito(f.numero));
      await cargar();
      onCambio();
    } catch (err) {
      setConfirmando(null);
      await fallo(err, 'No pudimos actualizar la orden.');
    } finally {
      setEnviando(false);
    }
  }

  async function despachar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!f) return;
    const v = validarTracking(tracking); // paso 7
    setErrTracking(v);
    if (v) {
      document.getElementById('ord_tracking')?.focus();
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const r = await api.avanzarOrdenAdmin(id, 'despachar', tracking.trim());
      // Paso 10, texto del CU.
      setExito(`Orden #${r.numero} marcada como Despachada. El comprador ya puede seguir el envío con el código ${r.tracking_code ?? ''}.`);
      setTracking('');
      await cargar();
      onCambio();
    } catch (err) {
      if (err instanceof ApiError && err.status === 422 && err.problema.errores?.[0]) setErrTracking(err.problema.errores[0].mensaje);
      else await fallo(err, 'No pudimos registrar el despacho.');
    } finally {
      setEnviando(false);
    }
  }

  async function corregir(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!f) return;
    const vt = validarTracking(tracking);
    const vm = motivo.trim() ? null : 'Indicá el motivo de la corrección.';
    setErrTracking(vt);
    setErrMotivo(vm);
    if (vt || vm) {
      document.getElementById(vt ? 'cor_tracking' : 'cor_motivo')?.focus();
      return;
    }
    setEnviando(true);
    try {
      const r = await api.corregirTrackingOrdenAdmin(id, tracking.trim(), motivo.trim());
      setCorrigiendo(false);
      setExito(`Código de seguimiento corregido a ${r.tracking_code}. Le reenviamos el aviso al comprador.`);
      await cargar();
      onCambio();
    } catch (err) {
      setCorrigiendo(false);
      await fallo(err, 'No pudimos corregir el código.');
    } finally {
      setEnviando(false);
    }
  }

  async function cancelar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!f) return;
    if (!motivo.trim()) {
      setErrMotivo('Indicá el motivo de la cancelación.');
      document.getElementById('can_motivo')?.focus();
      return;
    }
    setEnviando(true);
    try {
      const r = await api.cancelarOrdenAdmin(id, motivo.trim());
      setCancelando(false);
      setExito(
        `Orden ${r.numero} cancelada. ${r.unidades_restituidas > 0 ? `Se restituyeron ${r.unidades_restituidas} unidades al stock comercial.` : 'No había unidades descontadas para restituir.'} Le avisamos al comprador.`,
      );
      await cargar();
      onCambio();
    } catch (err) {
      setCancelando(false);
      await fallo(err, 'No pudimos cancelar la orden.');
    } finally {
      setEnviando(false);
    }
  }

  const abrirMotivo = (cual: 'cancelar' | 'corregir'): void => {
    setMotivo('');
    setErrMotivo(null);
    setErrTracking(null);
    setTracking(cual === 'corregir' ? (f?.tracking_code ?? '') : '');
    if (cual === 'cancelar') setCancelando(true);
    else setCorrigiendo(true);
  };

  const puede = (a: FichaOrdenAdmin['acciones'][number]) => f?.acciones.includes(a) ?? false;
  const direccion = f ? [f.entrega.calle && `${f.entrega.calle} ${f.entrega.numero ?? ''}`.trim(), f.entrega.localidad, f.entrega.provincia].filter(Boolean).join(', ') : '';

  return (
    <Dialogo abierto onCerrar={onCerrar} titulo={f ? `Orden ${f.numero}` : 'Orden'} ancho="ancho">
      {f === null && !error ? <EstadoCarga>Cargando…</EstadoCarga> : null}
      {error ? <Alerta tipo="error">{error}</Alerta> : null}
      {exito ? <Alerta tipo="ok">{exito}</Alerta> : null}
      {f ? (
        <>
          <dl className="datos-lista" style={{ marginBottom: '1rem' }}>
            <dt>Estado</dt>
            <dd>
              <Insignia variante={ESTADOS_ORDEN[f.estado].variante}>{ESTADOS_ORDEN[f.estado].etiqueta}</Insignia>
            </dd>
            <dt>Fecha</dt>
            <dd>{fechaHora(f.fecha)}</dd>
            <dt>Comprador</dt>
            <dd>
              {f.comprador.nombre} · {f.comprador.email}
            </dd>
            <dt>Entrega</dt>
            <dd>
              {f.entrega.servicio === 'home_delivery' ? 'Envío a domicilio' : 'Retiro en sucursal'}
              {direccion ? ` · ${direccion}` : ''}
              {f.entrega.codigo_postal ? ` · CP ${f.entrega.codigo_postal}` : ''}
            </dd>
            <dt>Pago</dt>
            <dd>
              {MEDIOS[f.pago.medio]}
              {f.pago.id_externo ? (
                <>
                  {' '}
                  · ID <span translate="no">{f.pago.id_externo}</span>
                </>
              ) : null}
              {f.pago.tiene_comprobante ? (
                <>
                  {' '}
                  <Boton variante="fantasma" onClick={() => void abrirPdf(() => api.comprobanteOrdenAdmin(id).then((r) => r.url)).catch(() => setError('No pudimos abrir el comprobante.'))}>
                    Ver comprobante
                  </Boton>
                </>
              ) : null}
            </dd>
            {f.tracking_code ? (
              <>
                <dt>Código de seguimiento</dt>
                <dd translate="no">{f.tracking_code}</dd>
              </>
            ) : null}
          </dl>

          <Tabla titulo="Productos" columnas={columnasLinea} filas={f.lineas} claveFila={(l) => `${l.sku ?? ''}-${l.titulo}`} />
          <dl className="datos-lista" style={{ margin: '0.8rem 0 1rem', fontVariantNumeric: 'tabular-nums' }}>
            <dt>Subtotal</dt>
            <dd>{precioARS(f.totales.subtotal)}</dd>
            <dt>Descuento por volumen</dt>
            <dd>{f.totales.descuento > 0 ? `− ${precioARS(f.totales.descuento)}` : '—'}</dd>
            <dt>Envío</dt>
            <dd>{precioARS(f.totales.envio)}</dd>
            <dt>Total</dt>
            <dd>
              <strong>{precioARS(f.totales.total)}</strong>
            </dd>
          </dl>

          {/* Paso 6: despacho con tracking obligatorio. */}
          {puede('despachar') ? (
            <form noValidate onSubmit={(e) => void despachar(e)} aria-labelledby="t-despacho" className="tarjeta" style={{ marginBottom: '1rem' }}>
              <h3 id="t-despacho" style={{ fontSize: '1.05rem', marginTop: 0 }}>
                Registrar despacho
              </h3>
              <Campo
                id="ord_tracking"
                etiqueta="Código de seguimiento *"
                placeholder="Ej.: CP123456789AR…"
                autoComplete="off"
                spellCheck={false}
                maxLength={120}
                value={tracking}
                onChange={(e) => setTracking(e.target.value)}
                error={errTracking ?? undefined}
              />
              <Boton variante="primario" type="submit" cargando={enviando}>
                Registrar Despacho y Tracking
              </Boton>
            </form>
          ) : null}

          <div className="dialogo__acciones" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
            {(['confirmar_pago', 'preparar', 'entregar'] as const).filter(puede).map((a) => (
              <Boton key={a} variante="primario" onClick={() => setConfirmando(a)}>
                {CONFIRMAR[a].boton}
              </Boton>
            ))}
            {puede('corregir_tracking') ? (
              <Boton variante="fantasma" onClick={() => abrirMotivo('corregir')}>
                Corregir Código de Tracking
              </Boton>
            ) : null}
            {puede('cancelar') ? (
              <Boton variante="peligro" onClick={() => abrirMotivo('cancelar')}>
                {f.estado === 'pending' && f.pago.medio === 'bank_transfer' ? 'Rechazar / Cancelar Orden' : 'Cancelar Orden'}
              </Boton>
            ) : null}
          </div>

          <section aria-labelledby="t-historial" style={{ marginTop: '1.2rem' }}>
            <h3 id="t-historial" style={{ fontSize: '1.05rem' }}>
              Historial
            </h3>
            {f.historial.length === 0 ? (
              <p className="campo__ayuda">Sin movimientos registrados.</p>
            ) : (
              <ol style={{ paddingLeft: '1.2rem', margin: 0 }}>
                {f.historial.map((h, i) => (
                  <li key={`${h.accion}-${i}`} style={{ marginBottom: '0.3rem' }}>
                    <strong>{HITOS[h.accion] ?? h.accion}</strong> · {fechaHora(h.fecha)}
                    {h.actor ? ` · ${h.actor}` : ''}
                    {typeof h.datos['motivo'] === 'string' ? <span className="campo__ayuda" style={{ display: 'block' }}>Motivo: {h.datos['motivo']}</span> : null}
                    {typeof h.datos['tracking_code'] === 'string' ? (
                      <span className="campo__ayuda" style={{ display: 'block' }}>
                        Código: <span translate="no">{h.datos['tracking_code']}</span>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      ) : null}

      {/* A3 / A5: confirmación modal. */}
      <Dialogo
        abierto={confirmando !== null}
        onCerrar={() => setConfirmando(null)}
        titulo={confirmando ? CONFIRMAR[confirmando].titulo : ''}
        acciones={
          <>
            <Boton variante="fantasma" autoFocus onClick={() => setConfirmando(null)}>
              Volver
            </Boton>
            <Boton variante="primario" cargando={enviando} onClick={() => confirmando && void ejecutar(confirmando)}>
              Confirmar
            </Boton>
          </>
        }
      >
        <p>{confirmando ? CONFIRMAR[confirmando].texto : ''}</p>
      </Dialogo>

      {/* A4: cancelación con motivo obligatorio. */}
      <Dialogo abierto={cancelando} onCerrar={() => setCancelando(false)} titulo="Cancelar la orden">
        <form noValidate onSubmit={(e) => void cancelar(e)}>
          <p>Se devuelven al stock comercial las unidades descontadas por esta orden y se avisa al comprador{f && (f.estado === 'paid' || f.estado === 'preparing' || f.estado === 'under_review') ? ', con la gestión del reembolso' : ''}.</p>
          <div className="campo">
            <label className="campo__label" htmlFor="can_motivo">
              Motivo *
            </label>
            <textarea
              id="can_motivo"
              className="campo__input"
              rows={3}
              maxLength={500}
              placeholder="Ej.: Transferencia no acreditada en plazo…"
              value={motivo}
              aria-invalid={errMotivo ? true : undefined}
              aria-describedby={errMotivo ? 'can_motivo-error' : undefined}
              onChange={(e) => setMotivo(e.target.value)}
            />
            {errMotivo ? (
              <span className="campo__error" id="can_motivo-error">
                {errMotivo}
              </span>
            ) : null}
          </div>
          <div className="dialogo__acciones">
            <Boton variante="fantasma" type="button" onClick={() => setCancelando(false)}>
              Volver
            </Boton>
            <Boton variante="peligro" type="submit" cargando={enviando}>
              Cancelar Orden
            </Boton>
          </div>
        </form>
      </Dialogo>

      {/* A6: corrección del tracking con motivo. */}
      <Dialogo abierto={corrigiendo} onCerrar={() => setCorrigiendo(false)} titulo="Corregir el código de seguimiento">
        <form noValidate onSubmit={(e) => void corregir(e)}>
          <Campo id="cor_tracking" etiqueta="Código correcto *" autoComplete="off" spellCheck={false} maxLength={120} value={tracking} onChange={(e) => setTracking(e.target.value)} error={errTracking ?? undefined} />
          <Campo id="cor_motivo" etiqueta="Motivo *" placeholder="Ej.: Error de tipeo…" autoComplete="off" maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} error={errMotivo ?? undefined} />
          <div className="dialogo__acciones">
            <Boton variante="fantasma" type="button" onClick={() => setCorrigiendo(false)}>
              Volver
            </Boton>
            <Boton variante="primario" type="submit" cargando={enviando}>
              Guardar y reenviar aviso
            </Boton>
          </div>
        </form>
      </Dialogo>
    </Dialogo>
  );
}
