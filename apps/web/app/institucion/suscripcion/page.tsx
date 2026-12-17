'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, EstadoCarga, EstadoError, GrupoOpciones, Insignia, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { precioARS, SiteNav } from '@/components/site-nav';
import { CampoComprobante, DatosTransferencia, validarComprobante } from '@/components/pago-b2b';
import { api, ApiError, type EstadoSuscripcion, type LudotecaInstitucional, PROBLEMA_COMPROBANTE_YA_INFORMADO } from '@/lib/api';
import { abrirPdf, CICLOS, ESTADOS, fechaCalendario, fechaHora } from '@/lib/cotizaciones';

const VOLVER = '/institucion/suscripcion';
type Cotizacion = LudotecaInstitucional['cotizaciones'][number];
type Pago = LudotecaInstitucional['pagos'][number];

/** Paso 3, Bloque 1: estado en lenguaje claro y aviso según el estado (textos del CU). */
const SUSCRIPCION: Record<EstadoSuscripcion, { etiqueta: string; variante: 'marca' | 'neutra' | 'ok' | 'off'; aviso: string | null }> = {
  pending_payment: { etiqueta: 'Pendiente de pago', variante: 'marca', aviso: 'Esperando la validación del pago y la asignación de ejemplares por Acalud.' },
  active: { etiqueta: 'Activa', variante: 'ok', aviso: null },
  past_due: { etiqueta: 'En mora', variante: 'off', aviso: 'Préstamos suspendidos hasta regularizar el pago; las devoluciones siguen habilitadas.' },
  cancellation_requested: { etiqueta: 'Baja solicitada', variante: 'neutra', aviso: 'Baja en curso.' },
  retrieving: { etiqueta: 'En recupero', variante: 'neutra', aviso: 'Baja en curso.' },
  closed: { etiqueta: 'Finalizada', variante: 'off', aviso: 'Suscripción finalizada.' },
  cancelled: { etiqueta: 'Cancelada', variante: 'off', aviso: 'Suscripción finalizada.' },
};

const PAGO: Record<Pago['estado'], { etiqueta: string; variante: 'marca' | 'ok' | 'off' }> = {
  pending_review: { etiqueta: 'Pendiente de revisión', variante: 'marca' },
  approved: { etiqueta: 'Aprobado', variante: 'ok' },
  rejected: { etiqueta: 'Rechazado', variante: 'off' },
};
const METODO: Record<Pago['metodo'], string> = { transfer: 'Transferencia', purchase_order: 'Orden de compra', mercado_pago: 'Mercado Pago' };

/** CU-37 (v2) · Ver Cotizaciones, Suscripción y Pagos B2B (Encargado Institucional). */
export default function SuscripcionPage() {
  const router = useRouter();
  const [escuelas, setEscuelas] = useState<{ id: string; nombre: string }[] | null>(null);
  const [escuela, setEscuela] = useState<string | null>(null);
  const [vista, setVista] = useState<LudotecaInstitucional | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'sin-permiso'>('cargando');
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);

  // Formulario de pago: renovación (null) o reemplazo de un comprobante rechazado (A5).
  const [informando, setInformando] = useState<{ reemplaza: Pago | null } | null>(null);
  const [metodo, setMetodo] = useState<string[]>([]);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/login?volver=${VOLVER}`); // A8: sesión expirada → CU-02
        return true;
      }
      return false;
    },
    [router],
  );

  useEffect(() => {
    // A7: escuelas donde soy Encargado activo; ?institucion= recuerda la elegida.
    api
      .misEscuelasEncargadas()
      .then((r) => {
        setEscuelas(r.escuelas);
        if (r.escuelas.length === 0) {
          setAviso('Solo el Encargado Institucional puede consultar la suscripción y los pagos.'); // A1
          setEstado('sin-permiso');
          return;
        }
        const pedida = new URLSearchParams(window.location.search).get('institucion');
        setEscuela(r.escuelas.some((e) => e.id === pedida) ? pedida : r.escuelas[0]!.id);
      })
      .catch((err: unknown) => {
        if (!alExpirar(err)) setEstado('error');
      });
  }, [alExpirar]);

  const cargar = useCallback(async (): Promise<void> => {
    if (!escuela) return;
    try {
      setVista(await api.verLudoteca(escuela));
      setEstado('ok');
    } catch (err) {
      if (alExpirar(err)) return;
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
        setAviso(err.problema.detail ?? 'Solo el Encargado Institucional puede consultar la suscripción y los pagos.');
        setEstado('sin-permiso');
      } else setEstado('error');
    }
  }, [escuela, alExpirar]);

  useEffect(() => {
    if (!escuela) return;
    setEstado('cargando');
    setInformando(null);
    setExito(null);
    setError(null);
    window.history.replaceState(null, '', escuelas && escuelas.length > 1 ? `${VOLVER}?institucion=${escuela}` : VOLVER);
    void cargar();
  }, [escuela, escuelas, cargar]);

  function abrirFormulario(reemplaza: Pago | null): void {
    setInformando({ reemplaza });
    setMetodo([]);
    setArchivo(null);
    setErrorForm(null);
    setExito(null);
  }

  async function enviar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!escuela || !informando) return;
    const m = metodo[0] as 'transfer' | 'purchase_order' | undefined;
    if (!m) {
      setErrorForm('Elegí el medio de pago.');
      return;
    }
    const v = validarComprobante(archivo, m); // paso 7 / A3
    if (v) {
      setErrorForm(v);
      return;
    }
    setErrorForm(null);
    setEnviando(true);
    try {
      await api.informarPagoSuscripcion(escuela, { metodo: m, comprobante: archivo!, reemplaza_pago_id: informando.reemplaza?.id });
      setInformando(null);
      // Paso 10, texto literal del CU.
      setExito('Recibimos tu comprobante. Acalud lo va a validar y te avisaremos por correo');
      await cargar();
    } catch (err) {
      if (alExpirar(err)) return;
      if (err instanceof ApiError && (err.problema.type === PROBLEMA_COMPROBANTE_YA_INFORMADO || err.status === 409)) {
        // A4 / A6: se informa el estado vigente y se vuelve a los bloques (paso 3).
        setInformando(null);
        setError(err.problema.detail ?? 'Ya hay un comprobante informado para este período.');
        await cargar();
      } else {
        setErrorForm(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos registrar el comprobante.') : 'No pudimos conectar. Intentá nuevamente.');
      }
    } finally {
      setEnviando(false);
    }
  }

  async function verComprobante(pagoId: string): Promise<void> {
    if (!escuela) return;
    try {
      await abrirPdf(() => api.comprobantePagoSuscripcion(escuela, pagoId).then((r) => r.url));
    } catch (err) {
      if (!alExpirar(err)) setError('No pudimos abrir el comprobante. Intentá nuevamente.');
    }
  }

  async function descargarPresupuesto(cotizacionId: string): Promise<void> {
    if (!escuela) return;
    try {
      await abrirPdf(() => api.pdfCotizacionEncargado(escuela, cotizacionId).then((r) => r.url));
    } catch (err) {
      if (!alExpirar(err)) setError('No pudimos abrir el PDF. Intentá nuevamente.');
    }
  }

  const columnasCotizacion: ColumnaTabla<Cotizacion>[] = [
    { clave: 'numero', encabezado: 'N.º', alinear: 'derecha', render: (c) => `#${c.numero}` },
    { clave: 'fecha', encabezado: 'Solicitada', ajustar: true, render: (c) => fechaHora(c.solicitada_en) },
    { clave: 'ciclo', encabezado: 'Ciclo', render: (c) => CICLOS[c.ciclo] },
    { clave: 'estado', encabezado: 'Estado', render: (c) => <Insignia variante={ESTADOS[c.estado].variante}>{ESTADOS[c.estado].etiqueta}</Insignia> },
    { clave: 'vigencia', encabezado: 'Vigente hasta', render: (c) => (c.valida_hasta ? fechaCalendario(c.valida_hasta) : '—') },
    { clave: 'importe', encabezado: 'Importe', alinear: 'derecha', render: (c) => (c.precio === null ? 'A definir' : precioARS(c.precio)) },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (c) => (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {c.estado === 'sent' ? (
            <Link className="boton boton--primario" href={`/institucion/presupuestos?id=${c.id}`} aria-label={`Revisar y aprobar el presupuesto #${c.numero}`}>
              Revisar y aprobar
            </Link>
          ) : null}
          {c.tiene_pdf ? (
            <Boton variante="fantasma" aria-label={`Descargar el PDF del presupuesto #${c.numero}`} onClick={() => void descargarPresupuesto(c.id)}>
              Descargar PDF
            </Boton>
          ) : null}
        </div>
      ),
    },
  ];

  const columnasPago: ColumnaTabla<Pago>[] = [
    { clave: 'periodo', encabezado: 'Período', render: (p) => `${fechaCalendario(p.periodo_inicio)} al ${fechaCalendario(p.periodo_fin)}` },
    { clave: 'importe', encabezado: 'Importe', alinear: 'derecha', render: (p) => precioARS(p.importe) },
    { clave: 'medio', encabezado: 'Medio', render: (p) => METODO[p.metodo] },
    {
      clave: 'estado',
      encabezado: 'Estado',
      render: (p) => (
        <>
          <Insignia variante={PAGO[p.estado].variante}>{PAGO[p.estado].etiqueta}</Insignia>
          {p.motivo_rechazo ? <span className="campo__ayuda" style={{ display: 'block' }}>Motivo: {p.motivo_rechazo}</span> : null}
        </>
      ),
    },
    { clave: 'acreditado', encabezado: 'Acreditado', ajustar: true, render: (p) => (p.acreditado_en ? fechaHora(p.acreditado_en) : '—') },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (p) => (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {p.tiene_comprobante ? (
            <Boton variante="fantasma" aria-label={`Ver el comprobante del período ${fechaCalendario(p.periodo_inicio)}`} onClick={() => void verComprobante(p.id)}>
              Ver comprobante
            </Boton>
          ) : null}
          {p.reemplazable ? (
            <Boton variante="primario" onClick={() => abrirFormulario(p)}>
              Subir nuevo comprobante
            </Boton>
          ) : null}
        </div>
      ),
    },
  ];

  const s = vista?.suscripcion ?? null;
  const vacia = vista !== null && s === null && vista.cotizaciones.length === 0;

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Módulo Ludotecas</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Suscripción y Cotizaciones</h1>

        {escuelas && escuelas.length > 1 && escuela ? (
          <div style={{ maxWidth: '24rem' }}>
            <Selector id="escuela" name="escuela" etiqueta="Establecimiento" value={escuela} onChange={(e) => setEscuela(e.target.value)}>
              {escuelas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </Selector>
          </div>
        ) : null}

        {estado === 'cargando' ? <EstadoCarga>Cargando tu ludoteca…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar la suscripción" /> : null}
        {estado === 'sin-permiso' ? <Alerta tipo="aviso">{aviso}</Alerta> : null}

        {estado === 'ok' && vista ? (
          <>
            {exito ? <Alerta tipo="ok">{exito}</Alerta> : null}
            {error ? <Alerta tipo="error">{error}</Alerta> : null}

            {vacia ? (
              // A2: estado vacío.
              <div className="tarjeta">
                <p style={{ marginTop: 0 }}>Tu escuela todavía no tiene cotizaciones.</p>
                <Link className="boton boton--primario" href="/institucion/cotizaciones/nueva">
                  Solicitar Cotización
                </Link>
              </div>
            ) : null}

            {/* Bloque 1 — Estado de la suscripción. */}
            {s ? (
              <section aria-labelledby="t-suscripcion" className="tarjeta" style={{ marginBottom: '1.4rem' }}>
                <h2 id="t-suscripcion" style={{ fontSize: '1.25rem', marginTop: 0 }}>
                  Suscripción <Insignia variante={SUSCRIPCION[s.estado].variante}>{SUSCRIPCION[s.estado].etiqueta}</Insignia>
                </h2>
                {SUSCRIPCION[s.estado].aviso ? <p>{SUSCRIPCION[s.estado].aviso}</p> : null}
                <dl className="datos-lista">
                  <dt>Ciclo de facturación</dt>
                  <dd>{CICLOS[s.ciclo]}</dd>
                  <dt>Importe acordado</dt>
                  <dd>
                    {precioARS(s.precio)} {s.ciclo === 'annual' ? 'por año' : 'por mes'}
                  </dd>
                  <dt>Inicio</dt>
                  <dd>{s.inicio ? fechaCalendario(s.inicio) : 'Se define cuando Acalud active la ludoteca'}</dd>
                  <dt>Próximo vencimiento</dt>
                  <dd>{s.proximo_vencimiento ? fechaCalendario(s.proximo_vencimiento) : '—'}</dd>
                </dl>
                {vista.puede_informar_renovacion && !informando ? (
                  <div style={{ marginTop: '0.8rem' }}>
                    <Boton variante="primario" onClick={() => abrirFormulario(null)}>
                      Informar pago de renovación
                    </Boton>
                  </div>
                ) : null}
                {/* CU-20 paso 1 / A2: baja del servicio o seguimiento de la baja en curso. */}
                {s.estado !== 'closed' && s.estado !== 'cancelled' ? (
                  <p style={{ margin: '1rem 0 0' }}>
                    <Link className="boton boton--fantasma" href={`/institucion/suscripcion/cancelacion?institucion=${escuela}`}>
                      {s.estado === 'cancellation_requested' || s.estado === 'retrieving'
                        ? 'Ver el estado de la baja'
                        : s.estado === 'pending_payment'
                          ? 'Cancelar alta pendiente'
                          : 'Solicitar Cancelación del Servicio'}
                    </Link>
                  </p>
                ) : null}
              </section>
            ) : null}

            {/* Pasos 5–7 / A5: formulario del comprobante. */}
            {informando && s ? (
              <form noValidate aria-labelledby="t-pago" onSubmit={(e) => void enviar(e)} className="tarjeta" style={{ marginBottom: '1.4rem' }}>
                <h2 id="t-pago" style={{ fontSize: '1.2rem', marginTop: 0 }}>
                  {informando.reemplaza ? 'Subir nuevo comprobante' : 'Informar pago de renovación'}
                </h2>
                {errorForm ? <Alerta tipo="error">{errorForm}</Alerta> : null}
                <dl className="datos-lista" style={{ marginBottom: '1rem' }}>
                  <dt>Período</dt>
                  <dd>
                    {informando.reemplaza
                      ? `${fechaCalendario(informando.reemplaza.periodo_inicio)} al ${fechaCalendario(informando.reemplaza.periodo_fin)}`
                      : `Desde el ${fechaCalendario(s.proximo_vencimiento!)} (${s.ciclo === 'annual' ? 'un año' : 'un mes'})`}
                  </dd>
                  <dt>Importe</dt>
                  <dd>
                    <strong>{precioARS(informando.reemplaza ? informando.reemplaza.importe : s.precio)}</strong>
                  </dd>
                </dl>
                <GrupoOpciones
                  id="metodo"
                  leyenda="Medio de pago"
                  tipo="radio"
                  requerido
                  opciones={[
                    { valor: 'transfer', etiqueta: 'Transferencia bancaria' },
                    { valor: 'purchase_order', etiqueta: 'Orden de compra institucional' },
                  ]}
                  valores={metodo}
                  onChange={setMetodo}
                />
                {metodo[0] === 'transfer' && vista.transferencia ? <DatosTransferencia datos={vista.transferencia} /> : null}
                {metodo[0] ? <CampoComprobante id="comprobante" metodo={metodo[0] as 'transfer' | 'purchase_order'} onCambiar={setArchivo} /> : null}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
                  <Boton variante="primario" type="submit" cargando={enviando}>
                    Enviar Comprobante
                  </Boton>
                  <Boton variante="fantasma" type="button" onClick={() => setInformando(null)}>
                    Cancelar
                  </Boton>
                </div>
              </form>
            ) : null}

            {/* Bloque 2 — Cotizaciones. */}
            {vista.cotizaciones.length > 0 ? (
              <section aria-labelledby="t-cotizaciones" style={{ marginBottom: '1.4rem' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'center', justifyContent: 'space-between' }}>
                  <h2 id="t-cotizaciones" style={{ fontSize: '1.25rem', margin: 0 }}>
                    Cotizaciones
                  </h2>
                  <Link className="boton boton--fantasma" href="/institucion/cotizaciones/nueva">
                    Solicitar nueva cotización
                  </Link>
                </div>
                <Tabla columnas={columnasCotizacion} filas={vista.cotizaciones} claveFila={(c) => c.id} />
              </section>
            ) : null}

            {/* Bloque 3 — Pagos. */}
            {s ? (
              <section aria-labelledby="t-pagos">
                <h2 id="t-pagos" style={{ fontSize: '1.25rem' }}>
                  Pagos
                </h2>
                {vista.pagos.length === 0 ? (
                  <p>Todavía no hay pagos registrados.</p>
                ) : (
                  <Tabla columnas={columnasPago} filas={vista.pagos} claveFila={(p) => p.id} />
                )}
              </section>
            ) : null}
          </>
        ) : null}
      </main>
    </>
  );
}
