'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, Insignia, Paginacion, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { precioARS } from '@/components/site-nav';
import { api, ApiError, type EstadoSuscripcion, type FichaSuscripcionAdmin, type SuscripcionAdminFila } from '@/lib/api';
import { abrirPdf, CICLOS, ESTADOS_PAGO, ESTADOS_SUSCRIPCION, fechaCalendario, fechaHora, hoyArgentina, METODOS_PAGO } from '@/lib/cotizaciones';

const TAMANIO = 20;
const ALERTAS: Record<string, string> = { activar: 'Activar', pago_por_revisar: 'Pago por revisar', vence_pronto: 'Vence pronto' };
type Pago = FichaSuscripcionAdmin['pagos'][number];

/** CU-34 · Pestaña "Suscripciones y Pagos" (paso 3). */
export function PestanaSuscripciones() {
  const [filtro, setFiltro] = useState({ estado: '', institucion: '' });
  const [aplicado, setAplicado] = useState(filtro);
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ datos: SuscripcionAdminFila[]; total: number } | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [abierta, setAbierta] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);

  const cargar = useCallback((): void => {
    setEstado('cargando');
    api
      .listarSuscripcionesAdmin({
        estado: (aplicado.estado || undefined) as EstadoSuscripcion | undefined,
        institucion: aplicado.institucion.trim() || undefined,
        pagina,
        tamanio: TAMANIO,
      })
      .then((r) => {
        setRes({ datos: r.datos, total: r.paginacion.total });
        setEstado('ok');
      })
      .catch(() => setEstado('error'));
  }, [aplicado, pagina]);

  useEffect(() => cargar(), [cargar]);

  const columnas: ColumnaTabla<SuscripcionAdminFila>[] = [
    { clave: 'numero', encabezado: 'Presupuesto', alinear: 'derecha', render: (s) => `#${s.numero_presupuesto}` },
    { clave: 'institucion', encabezado: 'Institución', ajustar: true, render: (s) => s.institucion },
    { clave: 'estado', encabezado: 'Estado', render: (s) => <Insignia variante={ESTADOS_SUSCRIPCION[s.estado]!.variante}>{ESTADOS_SUSCRIPCION[s.estado]!.etiqueta}</Insignia> },
    { clave: 'alerta', encabezado: 'Alerta', render: (s) => (s.alerta ? <Insignia variante="marca">{ALERTAS[s.alerta]}</Insignia> : '—') },
    { clave: 'importe', encabezado: 'Importe', alinear: 'derecha', render: (s) => `${precioARS(s.precio)} / ${s.ciclo === 'annual' ? 'año' : 'mes'}` },
    { clave: 'vence', encabezado: 'Próximo vencimiento', render: (s) => (s.proximo_vencimiento ? fechaCalendario(s.proximo_vencimiento) : '—') },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (s) => (
        <Boton variante={s.alerta === 'activar' ? 'primario' : 'fantasma'} aria-label={`Abrir la suscripción de ${s.institucion}`} onClick={() => setAbierta(s.id)}>
          {s.alerta === 'activar' ? 'Validar Pago y Asignar Flota' : 'Abrir'}
        </Boton>
      ),
    },
  ];

  return (
    <>
      {exito ? <Alerta tipo="ok">{exito}</Alerta> : null}
      <search>
        <form
          aria-label="Filtrar suscripciones"
          onSubmit={(e) => {
            e.preventDefault();
            setPagina(1);
            setAplicado({ ...filtro });
          }}
          style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'flex-end' }}
        >
          <div style={{ flex: '1 1 14rem' }}>
            <Campo id="sus_inst" name="institucion" etiqueta="Institución" type="search" autoComplete="off" value={filtro.institucion} onChange={(e) => setFiltro((f) => ({ ...f, institucion: e.target.value }))} />
          </div>
          <div style={{ flex: '0 1 13rem' }}>
            <Selector id="sus_estado" name="estado" etiqueta="Estado" value={filtro.estado} onChange={(e) => setFiltro((f) => ({ ...f, estado: e.target.value }))}>
              <option value="">Todos</option>
              {Object.entries(ESTADOS_SUSCRIPCION).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.etiqueta}
                </option>
              ))}
            </Selector>
          </div>
          <div style={{ marginBottom: '1rem' }}>
            <Boton variante="fantasma" type="submit">
              Aplicar
            </Boton>
          </div>
        </form>
      </search>
      {estado === 'cargando' ? <EstadoCarga>Cargando suscripciones…</EstadoCarga> : null}
      {estado === 'error' ? <EstadoError titulo="No pudimos cargar las suscripciones" /> : null}
      {estado === 'ok' && res ? (
        res.datos.length === 0 ? (
          <Alerta tipo="aviso">No hay suscripciones que coincidan.</Alerta>
        ) : (
          <>
            <Tabla titulo="Suscripciones (altas pendientes y pagos por revisar primero)" columnas={columnas} filas={res.datos} claveFila={(s) => s.id} />
            <Paginacion pagina={pagina} tamanio={TAMANIO} total={res.total} onCambiar={setPagina} />
          </>
        )
      ) : null}
      {abierta ? (
        <FichaSuscripcion
          key={abierta}
          id={abierta}
          onCerrar={() => setAbierta(null)}
          onCambio={(m) => {
            if (m) setExito(m);
            cargar();
          }}
        />
      ) : null}
    </>
  );
}

/** CU-34 pasos 4–11, A2, A6, A7 · Ficha: pagos, checklist de flota y activación. */
function FichaSuscripcion({ id, onCerrar, onCambio }: { id: string; onCerrar: () => void; onCambio: (mensaje: string | null) => void }) {
  const [f, setF] = useState<FichaSuscripcionAdmin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  const [inicio, setInicio] = useState(hoyArgentina());
  const [enviando, setEnviando] = useState(false);
  const [rechazo, setRechazo] = useState<Pago | null>(null);
  const [motivo, setMotivo] = useState('');
  const [confirmarMora, setConfirmarMora] = useState(false);

  const cargar = useCallback(async (): Promise<void> => {
    try {
      setF(await api.verFichaSuscripcion(id));
    } catch {
      setError('No pudimos abrir la suscripción.');
    }
  }, [id]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const fifo = (): void => {
    // Paso 5: auto-selección por antigüedad (los disponibles ya vienen en orden FIFO).
    if (!f) return;
    setElegidos(new Set(f.items.flatMap((i) => i.disponibles.slice(0, i.cantidad).map((d) => d.id))));
  };

  const alternar = (copiaId: string): void =>
    setElegidos((s) => {
      const n = new Set(s);
      if (n.has(copiaId)) n.delete(copiaId);
      else n.add(copiaId);
      return n;
    });

  const mensajeError = (err: unknown, porDefecto: string): string => (err instanceof ApiError ? (err.problema.detail ?? porDefecto) : 'No pudimos conectar. Intentá nuevamente.');

  async function activar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!f) return;
    // Paso 7: exactamente lo pactado por juego.
    const distinto = f.items.find((i) => i.disponibles.filter((d) => elegidos.has(d.id)).length !== i.cantidad);
    if (distinto) {
      const n = distinto.disponibles.filter((d) => elegidos.has(d.id)).length;
      setError(`${distinto.titulo}: seleccionaste ${n} y el presupuesto pide ${distinto.cantidad}.`);
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      const r = await api.activarSuscripcion(id, [...elegidos], inicio || null);
      // Paso 11, texto del CU.
      onCambio(`Suscripción #${r.numero_presupuesto} activada con éxito. Se asignaron ${r.ejemplares} ejemplares físicos en comodato y la ludoteca ya se encuentra habilitada para la escuela.`);
      onCerrar();
    } catch (err) {
      setError(mensajeError(err, 'No pudimos activar la suscripción.'));
      await cargar(); // A7: refresca los disponibles
    } finally {
      setEnviando(false);
    }
  }

  async function aprobarRenovacion(p: Pago): Promise<void> {
    try {
      const r = await api.aprobarPagoRenovacion(id, p.id);
      setAviso(`Pago aprobado. Próximo vencimiento: ${fechaCalendario(r.proximo_vencimiento)}.${r.reactivada ? ' La suscripción salió de mora.' : ''}`);
      onCambio(null);
      await cargar();
    } catch (err) {
      setError(mensajeError(err, 'No pudimos aprobar el pago.'));
    }
  }

  async function rechazar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!rechazo) return;
    if (motivo.trim() === '') {
      setError('Ingresá el motivo del rechazo.');
      return;
    }
    try {
      await api.rechazarPagoSuscripcion(id, rechazo.id, motivo.trim());
      setRechazo(null);
      setAviso('Comprobante rechazado. Le avisamos a la escuela con el motivo para que suba uno nuevo.');
      onCambio(null);
      await cargar();
    } catch (err) {
      setError(mensajeError(err, 'No pudimos rechazar el comprobante.'));
    }
  }

  async function mora(): Promise<void> {
    try {
      await api.pasarSuscripcionAMora(id);
      setConfirmarMora(false);
      setAviso('La suscripción pasó a mora: se suspendieron los préstamos nuevos y se avisó a la escuela.');
      onCambio(null);
      await cargar();
    } catch (err) {
      setConfirmarMora(false);
      setError(mensajeError(err, 'No pudimos pasar la suscripción a mora.'));
    }
  }

  const pendiente = f?.estado === 'pending_payment';
  const faltantes = f?.items.filter((i) => i.disponibles.length < i.cantidad) ?? [];

  const columnasPago: ColumnaTabla<Pago>[] = [
    { clave: 'periodo', encabezado: 'Período', render: (p) => `${fechaCalendario(p.periodo_inicio)} al ${fechaCalendario(p.periodo_fin)}` },
    { clave: 'importe', encabezado: 'Importe', alinear: 'derecha', render: (p) => precioARS(p.importe) },
    { clave: 'medio', encabezado: 'Medio', render: (p) => METODOS_PAGO[p.metodo] },
    {
      clave: 'estado',
      encabezado: 'Estado',
      render: (p) => (
        <>
          <Insignia variante={ESTADOS_PAGO[p.estado]!.variante}>{ESTADOS_PAGO[p.estado]!.etiqueta}</Insignia>
          {p.motivo_rechazo ? <span className="campo__ayuda" style={{ display: 'block' }}>Motivo: {p.motivo_rechazo}</span> : null}
          {p.acreditado_en ? <span className="campo__ayuda" style={{ display: 'block' }}>Acreditado: {fechaHora(p.acreditado_en)}</span> : null}
        </>
      ),
    },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (p) => (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {p.tiene_comprobante ? (
            <Boton variante="fantasma" onClick={() => void abrirPdf(() => api.comprobanteSuscripcionAdmin(id, p.id).then((r) => r.url)).catch(() => setError('No pudimos abrir el comprobante.'))}>
              Ver comprobante
            </Boton>
          ) : null}
          {p.estado === 'pending_review' && !pendiente ? (
            <Boton variante="primario" onClick={() => void aprobarRenovacion(p)}>
              Aprobar
            </Boton>
          ) : null}
          {p.estado === 'pending_review' ? (
            <Boton
              variante="peligro"
              onClick={() => {
                setMotivo('');
                setRechazo(p);
              }}
            >
              Rechazar Comprobante
            </Boton>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <Dialogo abierto onCerrar={onCerrar} titulo={f ? `Suscripción · Presupuesto #${f.numero_presupuesto}` : 'Suscripción'} ancho="ancho">
      {f === null && !error ? <EstadoCarga>Cargando…</EstadoCarga> : null}
      {error ? <Alerta tipo="error">{error}</Alerta> : null}
      {aviso ? <Alerta tipo="ok">{aviso}</Alerta> : null}
      {f ? (
        <>
          <dl className="datos-lista" style={{ marginBottom: '1rem' }}>
            <dt>Institución</dt>
            <dd>
              {f.institucion.razon_social} · CUIT {f.institucion.cuit}
            </dd>
            <dt>Cooperadora / Entidad de facturación</dt>
            <dd>{f.institucion.entidad_facturacion ?? 'No declarada'}</dd>
            <dt>Estado</dt>
            <dd>
              <Insignia variante={ESTADOS_SUSCRIPCION[f.estado]!.variante}>{ESTADOS_SUSCRIPCION[f.estado]!.etiqueta}</Insignia>
            </dd>
            <dt>Contrato</dt>
            <dd>
              {CICLOS[f.ciclo]} · {precioARS(f.precio)} · {f.jornadas_incluidas} jornada(s) incluida(s)
            </dd>
            <dt>Inicio / próximo vencimiento</dt>
            <dd>
              {f.inicio ? fechaCalendario(f.inicio) : '—'} / {f.proximo_vencimiento ? fechaCalendario(f.proximo_vencimiento) : '—'}
            </dd>
          </dl>

          <Tabla titulo="Pagos" columnas={columnasPago} filas={f.pagos} claveFila={(p) => p.id} />

          {pendiente ? (
            <form noValidate onSubmit={(e) => void activar(e)} aria-labelledby="t-activacion">
              <h3 id="t-activacion" style={{ fontSize: '1.1rem', margin: '1.2rem 0 0.5rem' }}>
                Asignación de flota en comodato
              </h3>
              {faltantes.length > 0 ? (
                // A2: flota insuficiente, con enlace a CU-31.
                <Alerta tipo="aviso">
                  {faltantes.map((i) => `Faltan ${i.cantidad - i.disponibles.length} ejemplares en depósito de ${i.titulo}.`).join(' ')}{' '}
                  <Link href="/admin/inventario">Ingresá un lote o reasigná stock B2C en Inventario.</Link>
                </Alerta>
              ) : null}
              <Boton variante="fantasma" type="button" onClick={fifo}>
                Auto-seleccionar por antigüedad (FIFO)
              </Boton>
              {f.items.map((i) => {
                const n = i.disponibles.filter((d) => elegidos.has(d.id)).length;
                return (
                  <fieldset key={i.producto_id} className="grupo-opciones" style={{ marginTop: '0.8rem' }}>
                    <legend className="grupo-opciones__leyenda">
                      {i.titulo} — {n} de {i.cantidad} seleccionados
                    </legend>
                    {i.disponibles.length === 0 ? <p className="campo__ayuda">No hay ejemplares disponibles en depósito.</p> : null}
                    <div className="grupo-opciones__lista checklist-ejemplares">
                      {i.disponibles.map((d) => (
                        <div key={d.id} className="grupo-opciones__opcion">
                          <input type="checkbox" id={`ej_${d.id}`} checked={elegidos.has(d.id)} onChange={() => alternar(d.id)} />
                          <label htmlFor={`ej_${d.id}`} translate="no">
                            {d.codigo} <span className="campo__ayuda">· alta {fechaCalendario(d.adquirida_en)}</span>
                          </label>
                        </div>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
              <div style={{ maxWidth: '14rem' }}>
                <Campo id="act_inicio" etiqueta="Fecha de inicio efectiva" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
              </div>
              <div className="dialogo__acciones">
                <Boton variante="primario" type="submit" cargando={enviando}>
                  Aprobar Pago y Activar Suscripción
                </Boton>
              </div>
            </form>
          ) : null}

          {f.asignados.length > 0 ? (
            <Tabla
              titulo="Ejemplares vinculados a la suscripción"
              columnas={[
                { clave: 'codigo', encabezado: 'Código', render: (a: FichaSuscripcionAdmin['asignados'][number]) => <span translate="no">{a.codigo}</span> },
                { clave: 'titulo', encabezado: 'Juego', ajustar: true, render: (a: FichaSuscripcionAdmin['asignados'][number]) => a.titulo },
                { clave: 'ubicacion', encabezado: 'Ubicación', ajustar: true, render: (a: FichaSuscripcionAdmin['asignados'][number]) => (a.ubicacion === 'on_loan' ? 'Prestado a un docente' : 'En la escuela') },
              ]}
              filas={f.asignados}
              claveFila={(a) => a.id}
            />
          ) : null}

          {f.estado === 'active' ? (
            <div className="dialogo__acciones">
              <Boton variante="peligro" onClick={() => setConfirmarMora(true)}>
                Pasar a mora
              </Boton>
            </div>
          ) : null}
        </>
      ) : null}

      <Dialogo abierto={rechazo !== null} onCerrar={() => setRechazo(null)} titulo="Rechazar comprobante">
        <form noValidate onSubmit={(e) => void rechazar(e)}>
          <div className="campo">
            <label className="campo__label" htmlFor="rech_motivo">
              Motivo *
            </label>
            <textarea id="rech_motivo" className="campo__input" rows={3} maxLength={2000} autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            <span className="campo__ayuda">La escuela lo ve y puede subir un nuevo comprobante.</span>
          </div>
          <div className="dialogo__acciones">
            <Boton variante="fantasma" type="button" onClick={() => setRechazo(null)}>
              Cancelar
            </Boton>
            <Boton variante="peligro" type="submit">
              Rechazar Comprobante
            </Boton>
          </div>
        </form>
      </Dialogo>

      <Dialogo
        abierto={confirmarMora}
        onCerrar={() => setConfirmarMora(false)}
        titulo="Pasar a mora"
        acciones={
          <>
            <Boton variante="fantasma" autoFocus onClick={() => setConfirmarMora(false)}>
              Cancelar
            </Boton>
            <Boton variante="peligro" onClick={() => void mora()}>
              Pasar a mora
            </Boton>
          </>
        }
      >
        <p>Se suspenden los préstamos nuevos de la escuela hasta que se acredite el pago; las devoluciones siguen habilitadas.</p>
      </Dialogo>
    </Dialogo>
  );
}
