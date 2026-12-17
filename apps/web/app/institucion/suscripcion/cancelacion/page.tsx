'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, GrupoOpciones, Insignia, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type PedidoCancelacion, PROBLEMA_BAJA_EN_CURSO, PROBLEMA_PRESTAMOS_ABIERTOS, type VistaCancelacion } from '@/lib/api';
import { CICLOS, fechaCalendario, fechaHora } from '@/lib/cotizaciones';
import { hoyAr } from '@/lib/periodo-escolar';

const VOLVER = '/institucion/suscripcion/cancelacion';
const CONDICION: Record<string, string> = { intact: 'Íntegro', incomplete: 'Incompleto', damaged: 'Dañado', missing: 'Faltante' };
const ESTADO_RETIRO: Record<string, string> = { open: 'Pendiente de coordinación', scheduled: 'Retiro agendado', in_progress: 'Retiro en curso', resolved: 'Acta verificada', closed: 'Acta cerrada' };
const CONFIRMACION = 'Confirmo que todos los ejemplares listados se encuentran reunidos para su devolución a Acalud.';
const MIN_DETALLE = 10;
type Ejemplar = VistaCancelacion['ejemplares'][number];
type Prestamo = VistaCancelacion['prestamos_abiertos'][number];

const columnasEjemplar: ColumnaTabla<Ejemplar>[] = [
  { clave: 'titulo', encabezado: 'Título', ajustar: true, render: (e) => e.titulo },
  { clave: 'codigo', encabezado: 'Código de caja', render: (e) => <span translate="no">{e.codigo}</span> },
  { clave: 'condicion', encabezado: 'Estado de conservación', render: (e) => CONDICION[e.condicion] ?? e.condicion },
];
const columnasPrestamo: ColumnaTabla<Prestamo>[] = [
  { clave: 'titulo', encabezado: 'Título', ajustar: true, render: (p) => p.titulo },
  { clave: 'codigo', encabezado: 'Código de caja', render: (p) => <span translate="no">{p.codigo}</span> },
  { clave: 'docente', encabezado: 'Docente responsable', ajustar: true, render: (p) => p.docente ?? '—' },
  { clave: 'desde', encabezado: 'Retirado el', ajustar: true, render: (p) => fechaHora(p.desde) },
];

/** CU-20 (v2) · Solicitar Cancelación de Suscripción (Encargado Institucional). */
export default function CancelacionPage() {
  const router = useRouter();
  const [escuela, setEscuela] = useState<string | null>(null);
  const [vista, setVista] = useState<VistaCancelacion | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'sin-permiso'>('cargando');
  const [aviso, setAviso] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);

  const [motivo, setMotivo] = useState('');
  const [detalle, setDetalle] = useState('');
  const [fecha, setFecha] = useState('');
  const [horario, setHorario] = useState('');
  const [contacto, setContacto] = useState('');
  const [confirmacion, setConfirmacion] = useState(false);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [modal, setModal] = useState<'baja' | 'alta' | null>(null);
  const [enviando, setEnviando] = useState(false);

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/login?volver=${VOLVER}`); // A7: sesión expirada → CU-02
        return true;
      }
      return false;
    },
    [router],
  );

  const cargar = useCallback(
    async (id: string): Promise<void> => {
      try {
        setVista(await api.verCancelacion(id));
        setEstado('ok');
      } catch (err) {
        if (alExpirar(err)) return;
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setAviso(err.problema.detail ?? 'Solo el Encargado Institucional puede solicitar la cancelación del servicio.');
          setEstado('sin-permiso');
        } else setEstado('error');
      }
    },
    [alExpirar],
  );

  useEffect(() => {
    api
      .misEscuelasEncargadas()
      .then((r) => {
        if (r.escuelas.length === 0) {
          setAviso('Solo el Encargado Institucional puede solicitar la cancelación del servicio.'); // A1
          setEstado('sin-permiso');
          return;
        }
        const pedida = new URLSearchParams(window.location.search).get('institucion');
        const id = r.escuelas.some((e) => e.id === pedida) ? pedida! : r.escuelas[0]!.id;
        setEscuela(id);
        void cargar(id);
      })
      .catch((err: unknown) => {
        if (!alExpirar(err)) setEstado('error');
      });
  }, [alExpirar, cargar]);

  // Paso 7 / A5: campos obligatorios, fecha no pasada y casilla tildada.
  function validar(): Record<string, string> {
    const e: Record<string, string> = {};
    if (!motivo) e['motivo'] = 'Elegí el motivo de la cancelación.';
    else if (motivo === 'otro' && detalle.trim().length < MIN_DETALLE) e['detalle'] = `Contanos el motivo en al menos ${MIN_DETALLE} caracteres.`;
    if (!fecha) e['fecha'] = 'Indicá la fecha sugerida para el retiro.';
    else if (fecha < hoyAr()) e['fecha'] = 'La fecha sugerida para el retiro no puede ser anterior a hoy.';
    if (!horario.trim()) e['horario'] = 'Indicá el horario en que la escuela puede entregar las cajas.';
    if (!contacto.trim()) e['contacto'] = 'Indicá la persona de contacto en la escuela.';
    if (!confirmacion) e['confirmacion'] = 'Confirmá que todos los ejemplares están reunidos para su devolución.';
    return e;
  }
  const ORDEN = ['motivo', 'detalle', 'fecha', 'horario', 'contacto', 'confirmacion'];
  const enfocar = (e: Record<string, string>) => {
    const k = ORDEN.find((x) => e[x]);
    if (k) requestAnimationFrame(() => document.getElementById(`baja-${k}`)?.focus());
  };

  function pedirConfirmacion(ev: FormEvent<HTMLFormElement>): void {
    ev.preventDefault();
    const e = validar();
    setErrores(e);
    setGeneral(null);
    if (Object.keys(e).length > 0) return enfocar(e); // A5: sin perder lo cargado
    setModal('baja'); // Paso 6: doble confirmación
  }

  async function confirmarBaja(): Promise<void> {
    if (!escuela) return;
    setEnviando(true);
    const d: PedidoCancelacion = { motivo, detalle: detalle.trim(), fecha, horario: horario.trim(), contacto: contacto.trim(), confirmacion };
    try {
      const r = await api.solicitarCancelacion(escuela, d);
      setModal(null);
      // Paso 11, texto literal del CU; la página pasa a la vista de estado de baja y recupero.
      setExito(`Solicitud de cancelación registrada (Ticket #${r.numero}). Acalud se pondrá en contacto para confirmar el retiro de los ${r.ejemplares} ejemplares y emitir el acta de cierre`);
      await cargar(escuela);
      requestAnimationFrame(() => document.getElementById('contenido')?.focus());
    } catch (err) {
      setModal(null);
      if (alExpirar(err)) return;
      if (err instanceof ApiError && err.status === 422 && err.problema.errores) {
        const m: Record<string, string> = {};
        for (const x of err.problema.errores) if (typeof x.campo === 'string') m[x.campo] ??= x.mensaje;
        setErrores(m);
        enfocar(m);
      } else if (err instanceof ApiError && (err.problema.type === PROBLEMA_PRESTAMOS_ABIERTOS || err.problema.type === PROBLEMA_BAJA_EN_CURSO || err.status === 409)) {
        // A2 / A3 detectados al revalidar (paso 8): se recarga la vista con el estado vigente.
        setGeneral(err.problema.detail ?? 'No se pudo registrar la cancelación.');
        await cargar(escuela);
      } else {
        // A7: los datos quedan cargados para reintentar.
        setGeneral(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos registrar la cancelación. Podés reintentar.') : 'No pudimos conectar. Tus datos siguen acá: podés reintentar.');
      }
    } finally {
      setEnviando(false);
    }
  }

  async function confirmarCancelacionAlta(): Promise<void> {
    if (!escuela) return;
    setEnviando(true);
    try {
      await api.cancelarAltaPendiente(escuela);
      setModal(null);
      setExito('Cancelamos el alta pendiente de pago. Avisamos a Acalud.');
      await cargar(escuela);
    } catch (err) {
      setModal(null);
      if (alExpirar(err)) return;
      setGeneral(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos cancelar el alta.') : 'No pudimos conectar. Podés reintentar.');
      await cargar(escuela);
    } finally {
      setEnviando(false);
    }
  }

  const s = vista?.suscripcion ?? null;
  const volver = escuela ? `/institucion/suscripcion?institucion=${escuela}` : '/institucion/suscripcion';
  const enCurso = s?.estado === 'cancellation_requested' || s?.estado === 'retrieving';
  const cancelable = s?.estado === 'active' || s?.estado === 'past_due';
  const cantidad = vista?.ejemplares.length ?? 0;

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '1.6rem', maxWidth: '860px' }}>
        <p className="eyebrow">Módulo Ludotecas</p>
        <h1 style={{ fontSize: 'clamp(1.6rem, 5vw, 2.3rem)', margin: '0.3rem 0 1rem' }}>{enCurso ? 'Estado de la baja y recupero' : 'Solicitar Cancelación del Servicio'}</h1>
        <p>
          <Link href={volver}>Volver a Suscripción y Cotizaciones</Link>
        </p>

        {estado === 'cargando' ? <EstadoCarga>Cargando tu suscripción…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar la suscripción" /> : null}
        {estado === 'sin-permiso' ? <Alerta tipo="aviso">{aviso}</Alerta> : null}

        {estado === 'ok' && vista ? (
          <>
            {exito ? <Alerta tipo="ok">{exito}</Alerta> : null}
            {general ? <Alerta tipo="error">{general}</Alerta> : null}

            {s === null ? <Alerta tipo="aviso">Tu escuela no tiene una suscripción de ludoteca para cancelar.</Alerta> : null}

            {/* A2: suscripción finalizada. */}
            {s && (s.estado === 'closed' || s.estado === 'cancelled') && !exito ? <Alerta tipo="aviso">La suscripción ya fue finalizada.</Alerta> : null}

            {/* A2 (pending_payment): cancelar el alta sin acta de recupero. */}
            {s?.estado === 'pending_payment' ? (
              <section aria-labelledby="t-alta" className="tarjeta">
                <h2 id="t-alta" style={{ fontSize: '1.2rem', marginTop: 0 }}>
                  Alta pendiente de pago
                </h2>
                <p>La suscripción del presupuesto #{s.numero_presupuesto} todavía no tiene ejemplares asignados. Podés cancelar el alta: no hace falta coordinar ningún retiro y Acalud recibirá el aviso.</p>
                <Boton variante="peligro" onClick={() => setModal('alta')}>
                  Cancelar alta pendiente
                </Boton>
              </section>
            ) : null}

            {/* A2 / paso 11: baja en curso, con el ticket de retiro y el avance del acta. */}
            {enCurso && vista.retiro ? (
              <section aria-labelledby="t-retiro" className="tarjeta" style={{ marginBottom: '1.4rem' }}>
                <h2 id="t-retiro" style={{ fontSize: '1.2rem', marginTop: 0 }}>
                  Ticket de retiro #{vista.retiro.numero} <Insignia variante="neutra">{ESTADO_RETIRO[vista.retiro.estado] ?? vista.retiro.estado}</Insignia>
                </h2>
                {!exito ? <p>Ya existe un proceso de baja en curso (Ticket #{vista.retiro.numero}).</p> : null}
                <dl className="datos-lista">
                  <dt>Fecha de retiro</dt>
                  <dd>{vista.retiro.fecha ? fechaCalendario(vista.retiro.fecha) : 'A coordinar con Acalud'}</dd>
                  <dt>Acta de recupero</dt>
                  <dd>
                    {vista.retiro.verificados} de {vista.retiro.total} ejemplares verificados por Acalud
                  </dd>
                </dl>
                {vista.retiro.total > 0 ? (
                  <progress max={vista.retiro.total} value={vista.retiro.verificados} aria-label="Avance del acta de recupero" style={{ width: '100%', marginTop: '0.6rem' }} />
                ) : null}
                <p className="campo__ayuda">
                  Los préstamos a docentes quedan bloqueados. Seguís pudiendo consultar y exportar los reportes del Proyecto Institucional en el <Link href="/institucion/dashboard">Dashboard</Link>.
                </p>
              </section>
            ) : null}

            {/* A3: préstamos abiertos con docentes. */}
            {cancelable && vista.prestamos_abiertos.length > 0 ? (
              <section aria-labelledby="t-prestamos">
                <Alerta tipo="aviso">
                  Para iniciar la cancelación primero debés registrar la devolución física de todos los ejemplares prestados a docentes.{' '}
                  <Link href={`/institucion/ludoteca/prestamos?institucion=${escuela}`}>Registrar devoluciones</Link>
                </Alerta>
                <h2 id="t-prestamos" style={{ fontSize: '1.2rem' }}>
                  Préstamos pendientes de devolución
                </h2>
                <Tabla columnas={columnasPrestamo} filas={vista.prestamos_abiertos} claveFila={(p) => p.codigo} />
              </section>
            ) : null}

            {/* Paso 4: pantalla de confirmación de baja. */}
            {cancelable && vista.prestamos_abiertos.length === 0 ? (
              <>
                <section aria-labelledby="t-resumen" className="tarjeta" style={{ marginBottom: '1.4rem' }}>
                  <h2 id="t-resumen" style={{ fontSize: '1.2rem', marginTop: 0 }}>
                    Resumen de la suscripción
                  </h2>
                  <dl className="datos-lista">
                    <dt>Plan</dt>
                    <dd>Presupuesto #{s!.numero_presupuesto}</dd>
                    <dt>Ciclo de facturación</dt>
                    <dd>{CICLOS[s!.ciclo]}</dd>
                    <dt>Próximo vencimiento</dt>
                    <dd>{s!.proximo_vencimiento ? fechaCalendario(s!.proximo_vencimiento) : '—'}</dd>
                  </dl>
                </section>

                <section aria-labelledby="t-ejemplares" style={{ marginBottom: '1.4rem' }}>
                  <h2 id="t-ejemplares" style={{ fontSize: '1.2rem' }}>
                    Ejemplares a restituir ({cantidad})
                  </h2>
                  {cantidad === 0 ? <p>La suscripción no tiene ejemplares asignados. Acalud revisará la baja y la cerrará administrativamente.</p> : <Tabla columnas={columnasEjemplar} filas={vista.ejemplares} claveFila={(e) => e.codigo} />}
                </section>

                {/* RN-03 / RN-11 / RN-20.2: aviso contractual de comodato. */}
                <Alerta tipo="aviso">
                  Los ejemplares son propiedad de Acalud en comodato: el servicio no se cierra hasta que Acalud los retire y verifique la totalidad en el acta de recupero. Desde la solicitud, los docentes no podrán retirar nuevos juegos. Vas a seguir pudiendo consultar los reportes históricos del Proyecto Institucional.
                </Alerta>

                <form noValidate aria-labelledby="t-datos" onSubmit={pedirConfirmacion} className="tarjeta" style={{ marginTop: '1.4rem' }}>
                  <h2 id="t-datos" style={{ fontSize: '1.2rem', marginTop: 0 }}>
                    Datos de la baja y del retiro
                  </h2>
                  <Selector id="baja-motivo" etiqueta="Motivo de cancelación *" value={motivo} onChange={(e) => setMotivo(e.target.value)} error={errores['motivo']}>
                    <option value="">Elegí un motivo</option>
                    {vista.motivos.map((m) => (
                      <option key={m.valor} value={m.valor}>
                        {m.texto}
                      </option>
                    ))}
                  </Selector>
                  <div className="campo">
                    <label className="campo__label" htmlFor="baja-detalle">
                      {motivo === 'otro' ? 'Detalle del motivo *' : 'Detalle del motivo (opcional)'}
                    </label>
                    <textarea
                      id="baja-detalle"
                      name="detalle"
                      className="campo__input"
                      rows={3}
                      maxLength={2000}
                      autoComplete="off"
                      value={detalle}
                      aria-invalid={errores['detalle'] ? true : undefined}
                      aria-describedby={errores['detalle'] ? 'baja-detalle-error' : undefined}
                      onChange={(e) => setDetalle(e.target.value)}
                    />
                    {errores['detalle'] ? (
                      <span className="campo__error" id="baja-detalle-error">
                        {errores['detalle']}
                      </span>
                    ) : null}
                  </div>
                  <Campo id="baja-fecha" type="date" etiqueta="Fecha sugerida para el retiro *" min={hoyAr()} value={fecha} onChange={(e) => setFecha(e.target.value)} error={errores['fecha']} />
                  <Campo
                    id="baja-horario"
                    etiqueta="Horario para la entrega de cajas *"
                    placeholder="Ej.: martes y jueves de 9 a 12…"
                    autoComplete="off"
                    maxLength={120}
                    value={horario}
                    onChange={(e) => setHorario(e.target.value)}
                    error={errores['horario']}
                  />
                  <Campo
                    id="baja-contacto"
                    etiqueta="Persona de contacto en la escuela *"
                    placeholder="Nombre y teléfono o interno…"
                    autoComplete="off"
                    maxLength={200}
                    value={contacto}
                    onChange={(e) => setContacto(e.target.value)}
                    error={errores['contacto']}
                  />
                  <GrupoOpciones
                    id="baja-confirmacion"
                    leyenda="Confirmación"
                    tipo="checkbox"
                    requerido
                    opciones={[{ valor: 'si', etiqueta: CONFIRMACION }]}
                    valores={confirmacion ? ['si'] : []}
                    onChange={(v) => setConfirmacion(v.includes('si'))}
                    error={errores['confirmacion']}
                  />
                  <Boton variante="peligro" type="submit">
                    Confirmar Solicitud de Cancelación
                  </Boton>
                </form>
              </>
            ) : null}
          </>
        ) : null}

        {/* Paso 6 / A4: doble confirmación; "Volver" no cambia nada. */}
        <Dialogo
          abierto={modal === 'baja'}
          onCerrar={() => setModal(null)}
          titulo="Confirmar la cancelación"
          acciones={
            <>
              <Boton variante="fantasma" onClick={() => setModal(null)}>
                Volver
              </Boton>
              <Boton variante="peligro" cargando={enviando} onClick={() => void confirmarBaja()}>
                Sí, solicitar la cancelación
              </Boton>
            </>
          }
        >
          <p>Esta acción bloqueará nuevos préstamos de la ludoteca e iniciará el retiro de {cantidad} ejemplares. ¿Deseás continuar?</p>
        </Dialogo>

        <Dialogo
          abierto={modal === 'alta'}
          onCerrar={() => setModal(null)}
          titulo="Cancelar el alta pendiente"
          acciones={
            <>
              <Boton variante="fantasma" onClick={() => setModal(null)}>
                Volver
              </Boton>
              <Boton variante="peligro" cargando={enviando} onClick={() => void confirmarCancelacionAlta()}>
                Sí, cancelar el alta
              </Boton>
            </>
          }
        >
          <p>La suscripción quedará cancelada y no se asignarán ejemplares. ¿Deseás continuar?</p>
        </Dialogo>
      </main>
    </>
  );
}
