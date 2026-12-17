'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, GrupoOpciones, Insignia, Paginacion, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { api, ApiError, type EstadoTicket, type TicketAdmin, type TicketAdminDetalle, type TipoTicket } from '@/lib/api';
import { ESTADOS_TICKET, fechaCalendario, fechaHora, TIPOS_TICKET } from '@/lib/cotizaciones';

const TAMANIO = 20;

/** CU-34 · Pestaña "Tickets de Mantenimiento, Reposición y Jornadas" (paso 3, A3, A4). */
export function PestanaTickets() {
  const [filtro, setFiltro] = useState({ tipo: '', estado: '' });
  const [aplicado, setAplicado] = useState(filtro);
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ datos: TicketAdmin[]; total: number } | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [abierto, setAbierto] = useState<string | null>(null);

  const cargar = useCallback((): void => {
    setEstado('cargando');
    api
      .listarTicketsAdmin({ tipo: (aplicado.tipo || undefined) as TipoTicket | undefined, estado: (aplicado.estado || undefined) as EstadoTicket | undefined, pagina, tamanio: TAMANIO })
      .then((r) => {
        setRes({ datos: r.datos, total: r.paginacion.total });
        setEstado('ok');
      })
      .catch(() => setEstado('error'));
  }, [aplicado, pagina]);

  useEffect(() => cargar(), [cargar]);

  const columnas: ColumnaTabla<TicketAdmin>[] = [
    { clave: 'tipo', encabezado: 'Tipo', render: (t) => `${TIPOS_TICKET[t.tipo]}${t.fuera_de_cupo ? ' (fuera de cupo)' : ''}` },
    { clave: 'estado', encabezado: 'Estado', render: (t) => <Insignia variante={ESTADOS_TICKET[t.estado]!.variante}>{ESTADOS_TICKET[t.estado]!.etiqueta}</Insignia> },
    { clave: 'institucion', encabezado: 'Institución', ajustar: true, render: (t) => t.institucion },
    { clave: 'ejemplar', encabezado: 'Ejemplar', ajustar: true, render: (t) => (t.codigo_ejemplar ? <span translate="no">{t.codigo_ejemplar}</span> : '—') },
    { clave: 'fecha', encabezado: 'Agendado', render: (t) => (t.fecha_agendada ? fechaCalendario(t.fecha_agendada) : '—') },
    { clave: 'creado', encabezado: 'Creado', ajustar: true, render: (t) => fechaHora(t.creado_en) },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (t) => (
        <Boton variante={t.estado === 'open' ? 'primario' : 'fantasma'} aria-label={`Atender el ticket de ${TIPOS_TICKET[t.tipo]} de ${t.institucion}`} onClick={() => setAbierto(t.id)}>
          Atender
        </Boton>
      ),
    },
  ];

  return (
    <>
      <search>
        <form
          aria-label="Filtrar tickets"
          onSubmit={(e) => {
            e.preventDefault();
            setPagina(1);
            setAplicado({ ...filtro });
          }}
          style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'flex-end' }}
        >
          <div style={{ flex: '0 1 13rem' }}>
            <Selector id="tk_tipo" name="tipo" etiqueta="Tipo" value={filtro.tipo} onChange={(e) => setFiltro((f) => ({ ...f, tipo: e.target.value }))}>
              <option value="">Todos</option>
              {(['maintenance', 'replacement', 'special_workshop'] as const).map((k) => (
                <option key={k} value={k}>
                  {TIPOS_TICKET[k]}
                </option>
              ))}
            </Selector>
          </div>
          <div style={{ flex: '0 1 12rem' }}>
            <Selector id="tk_estado" name="estado" etiqueta="Estado" value={filtro.estado} onChange={(e) => setFiltro((f) => ({ ...f, estado: e.target.value }))}>
              <option value="">Todos</option>
              {Object.entries(ESTADOS_TICKET).map(([k, v]) => (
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
      {estado === 'cargando' ? <EstadoCarga>Cargando tickets…</EstadoCarga> : null}
      {estado === 'error' ? <EstadoError titulo="No pudimos cargar los tickets" /> : null}
      {estado === 'ok' && res ? (
        res.datos.length === 0 ? (
          <Alerta tipo="aviso">No hay tickets que coincidan.</Alerta>
        ) : (
          <>
            <Tabla titulo="Tickets (abiertos primero)" columnas={columnas} filas={res.datos} claveFila={(t) => t.id} />
            <Paginacion pagina={pagina} tamanio={TAMANIO} total={res.total} onCambiar={setPagina} />
          </>
        )
      ) : null}
      {abierto ? <DetalleTicket key={abierto} id={abierto} onCerrar={() => setAbierto(null)} onCambio={cargar} /> : null}
    </>
  );
}

function DetalleTicket({ id, onCerrar, onCambio }: { id: string; onCerrar: () => void; onCambio: () => void }) {
  const [t, setT] = useState<TicketAdminDetalle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [fecha, setFecha] = useState('');
  const [reemplazo, setReemplazo] = useState('');
  const [cierre, setCierre] = useState<string[]>(['resolved']);
  const [notas, setNotas] = useState('');

  const cargar = useCallback(async (): Promise<void> => {
    try {
      const d = await api.verTicketAdmin(id);
      setT(d);
      setFecha(d.fecha_agendada ?? '');
    } catch {
      setError('No pudimos abrir el ticket.');
    }
  }, [id]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  /** Ejecuta una acción, muestra el resultado y refresca ticket y bandeja. */
  async function hacer(accion: () => Promise<unknown>, ok: string): Promise<void> {
    setError(null);
    try {
      await accion();
      setAviso(ok);
      onCambio();
      await cargar();
    } catch (err) {
      setAviso(null);
      setError(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos completar la acción.') : 'No pudimos conectar.');
    }
  }

  async function resolver(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (notas.trim() === '') {
      setError('Ingresá las notas de resolución.');
      return;
    }
    await hacer(() => api.resolverTicket(id, cierre[0] as 'resolved' | 'closed', notas.trim()), cierre[0] === 'closed' ? 'Ticket cerrado. Le avisamos a la escuela.' : 'Ticket resuelto. Le avisamos a la escuela.');
  }

  const abierto = t !== null && t.estado !== 'closed';
  const conEjemplar = t?.tipo === 'maintenance' || t?.tipo === 'replacement';

  return (
    <Dialogo abierto onCerrar={onCerrar} titulo={t ? `Ticket de ${TIPOS_TICKET[t.tipo]!.toLowerCase()} · ${t.institucion}` : 'Ticket'} ancho="ancho">
      {t === null && !error ? <EstadoCarga>Cargando…</EstadoCarga> : null}
      {error ? <Alerta tipo="error">{error}</Alerta> : null}
      {aviso ? <Alerta tipo="ok">{aviso}</Alerta> : null}
      {t ? (
        <>
          <dl className="datos-lista" style={{ marginBottom: '1rem' }}>
            <dt>Estado</dt>
            <dd>
              <Insignia variante={ESTADOS_TICKET[t.estado]!.variante}>{ESTADOS_TICKET[t.estado]!.etiqueta}</Insignia>
              {t.fuera_de_cupo ? ' · fuera de cupo' : ''}
            </dd>
            <dt>Descripción de la escuela</dt>
            <dd>{t.descripcion}</dd>
            {t.ejemplar ? (
              <>
                <dt>Ejemplar</dt>
                <dd>
                  <span translate="no">{t.ejemplar.codigo}</span> · {t.ejemplar.titulo} ·{' '}
                  {t.ejemplar.en_la_escuela ? (t.ejemplar.ubicacion === 'on_loan' ? 'prestado a un docente' : 'en la escuela') : 'en Acalud (mantenimiento)'}
                </dd>
              </>
            ) : null}
            {t.notas_resolucion ? (
              <>
                <dt>Resolución</dt>
                <dd>{t.notas_resolucion}</dd>
              </>
            ) : null}
          </dl>

          {abierto ? (
            <>
              {t.estado === 'open' || t.estado === 'scheduled' ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'flex-end' }}>
                  <div style={{ maxWidth: '12rem' }}>
                    <Campo id="tk_fecha" etiqueta={t.tipo === 'special_workshop' ? 'Fecha de la jornada' : 'Fecha agendada'} type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
                  </div>
                  <div style={{ marginBottom: '1rem', display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <Boton variante="fantasma" disabled={!fecha} onClick={() => void hacer(() => api.agendarTicket(id, fecha), `Ticket agendado para el ${fechaCalendario(fecha)}.`)}>
                      {t.estado === 'scheduled' ? 'Reprogramar' : 'Agendar'}
                    </Boton>
                    <Boton variante="fantasma" onClick={() => void hacer(() => api.iniciarTicket(id), 'Ticket en curso.')}>
                      Marcar en curso
                    </Boton>
                  </div>
                </div>
              ) : null}

              {conEjemplar && t.ejemplar ? (
                <section aria-labelledby="t-ejemplar" style={{ margin: '0.6rem 0 1rem' }}>
                  <h3 id="t-ejemplar" style={{ fontSize: '1.05rem', margin: '0 0 0.5rem' }}>
                    Movimientos del ejemplar
                  </h3>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'flex-end' }}>
                    {t.ejemplar.en_la_escuela ? (
                      <Boton variante="fantasma" onClick={() => void hacer(() => api.retirarEjemplarTicket(id), `${t.ejemplar!.codigo} pasó a mantenimiento.`)}>
                        Retirar a mantenimiento
                      </Boton>
                    ) : (
                      <Boton variante="fantasma" onClick={() => void hacer(() => api.reingresarEjemplarTicket(id), `${t.ejemplar!.codigo} volvió reparado a la escuela.`)}>
                        Reingresar reparado
                      </Boton>
                    )}
                    <div style={{ minWidth: '14rem' }}>
                      <Selector id="tk_reemplazo" etiqueta="Ejemplar de reemplazo" value={reemplazo} onChange={(e) => setReemplazo(e.target.value)}>
                        <option value="">{t.reemplazos_disponibles.length ? 'Elegí uno (más antiguo primero)' : 'No hay disponibles en depósito'}</option>
                        {t.reemplazos_disponibles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.codigo}
                          </option>
                        ))}
                      </Selector>
                    </div>
                    <div style={{ marginBottom: '1rem' }}>
                      <Boton variante="fantasma" disabled={!reemplazo} onClick={() => void hacer(() => api.reemplazarEjemplarTicket(id, reemplazo), 'Reemplazo asignado a la escuela.')}>
                        Asignar reemplazo
                      </Boton>
                    </div>
                  </div>
                </section>
              ) : null}

              <form noValidate onSubmit={(e) => void resolver(e)} aria-labelledby="t-resolver">
                <h3 id="t-resolver" style={{ fontSize: '1.05rem', margin: '0 0 0.5rem' }}>
                  Resolución
                </h3>
                <GrupoOpciones
                  id="tk_cierre"
                  leyenda="Dejar el ticket"
                  tipo="radio"
                  opciones={[
                    { valor: 'resolved', etiqueta: 'Resuelto' },
                    { valor: 'closed', etiqueta: 'Cerrado' },
                  ]}
                  valores={cierre}
                  onChange={setCierre}
                />
                <div className="campo">
                  <label className="campo__label" htmlFor="tk_notas">
                    Notas de resolución *
                  </label>
                  <textarea id="tk_notas" className="campo__input" rows={3} maxLength={4000} value={notas} onChange={(e) => setNotas(e.target.value)} />
                  <span className="campo__ayuda">Le llegan a la escuela.</span>
                </div>
                <div className="dialogo__acciones">
                  <Boton variante="primario" type="submit">
                    Guardar resolución
                  </Boton>
                </div>
              </form>
            </>
          ) : null}
        </>
      ) : null}
    </Dialogo>
  );
}
