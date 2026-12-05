'use client';

import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, GrupoOpciones, Selector } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type FormularioSolicitud, PROBLEMA_CUPO_AGOTADO, PROBLEMA_EJEMPLAR_PRESTADO, type TipoSolicitud } from '@/lib/api';
import { hoyAr } from '@/lib/periodo-escolar';

const TIPOS = [
  { valor: 'maintenance', etiqueta: 'Mantenimiento de ejemplar: piezas sueltas, cartas, dados o reparación menor' },
  { valor: 'replacement', etiqueta: 'Reposición completa: daño severo que impide usarlo en el aula' },
  { valor: 'special_workshop', etiqueta: 'Jornada lúdica especial: una fecha para un evento del PI' },
];
const CONDICION: Record<string, string> = { intact: 'íntegro', incomplete: 'incompleto', damaged: 'dañado' };
const ESTADO: Record<string, string> = { open: 'abierta', scheduled: 'agendada', in_progress: 'en curso' };
const ESTADO_ABONO: Record<string, string> = { pending_payment: 'pendiente de pago', past_due: 'en mora', cancellation_requested: 'con baja solicitada', retrieving: 'en retiro', closed: 'cerrada', cancelled: 'cancelada' };
const fechaDia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const MIN = 15;

/** CU-19 (v2) · Nueva solicitud de mantenimiento, reposición o jornada especial (Encargado). */
export default function NuevaSolicitudPage() {
  const router = useRouter();
  const [escuela, setEscuela] = useState<string | null>(null);
  const [form, setForm] = useState<FormularioSolicitud | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'bloqueado'>('cargando');
  const [aviso, setAviso] = useState<string | null>(null);

  const [tipo, setTipo] = useState<TipoSolicitud | ''>('');
  const [buscar, setBuscar] = useState('');
  const [ejemplar, setEjemplar] = useState('');
  const [severidad, setSeveridad] = useState<'incomplete' | 'damaged' | ''>('');
  const [descripcion, setDescripcion] = useState('');
  const [fecha, setFecha] = useState('');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<{ texto: string; enlace?: { href: string; texto: string } } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [fueraDeCupo, setFueraDeCupo] = useState(false);

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login?volver=/institucion/ludoteca/servicios/nueva'); // A7: a CU-02
        return true;
      }
      return false;
    },
    [router],
  );

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    // Desde CU-24 (devolución con daño): ejemplar y observaciones precargados.
    const t = qs.get('tipo');
    if (t === 'maintenance' || t === 'replacement' || t === 'special_workshop') setTipo(t);
    setEjemplar(qs.get('ejemplar') ?? '');
    setDescripcion(qs.get('descripcion') ?? '');
    const sev = qs.get('severidad');
    if (sev === 'incomplete' || sev === 'damaged') setSeveridad(sev);
    api
      .misMembresias()
      .then(async (r) => {
        const propia = r.escuelas.find((e) => e.id === qs.get('institucion') && e.rol === 'encargado') ?? r.escuelas.find((e) => e.rol === 'encargado');
        if (!propia) {
          setAviso('Solo el Encargado de Ludoteca puede abrir solicitudes de servicio.'); // A1
          setEstado('bloqueado');
          return;
        }
        setEscuela(propia.id);
        const f = await api.formularioSolicitud(propia.id);
        setForm(f);
        if (!f.habilitado) {
          // A1: informa el estado vigente del abono.
          setAviso(f.estado_suscripcion === null ? 'La escuela no tiene una ludoteca activa.' : `No se pueden abrir solicitudes: la suscripción está ${ESTADO_ABONO[f.estado_suscripcion] ?? f.estado_suscripcion}.`);
          setEstado('bloqueado');
        } else setEstado('ok');
      })
      .catch((err: unknown) => {
        if (alExpirar(err)) return;
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setAviso(err.problema.detail ?? 'Solo el Encargado de Ludoteca puede abrir solicitudes de servicio.');
          setEstado('bloqueado');
        } else setEstado('error');
      });
  }, [alExpirar]);

  const fisico = tipo === 'maintenance' || tipo === 'replacement';
  const cupo = form?.cupo ?? null;
  const sinCupo = cupo !== null && cupo.usadas >= cupo.incluidas;
  // Paso 5 (RNF-01): buscador por título o código; solo habilita los que están en estantería y sin ticket.
  const visibles = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return (form?.ejemplares ?? []).filter((e) => !q || e.titulo.toLowerCase().includes(q) || e.codigo.toLowerCase().includes(q) || e.id === ejemplar);
  }, [form, buscar, ejemplar]);
  const elegido = form?.ejemplares.find((e) => e.id === ejemplar) ?? null;

  function validar(): Record<string, string> {
    const e: Record<string, string> = {};
    const hoy = hoyAr();
    if (!tipo) e['tipo'] = 'Elegí el tipo de solicitud.';
    if (fisico && !ejemplar) e['ejemplar'] = 'Elegí el ejemplar afectado.';
    if (tipo === 'maintenance' && !severidad) e['severidad'] = 'Indicá si el ejemplar está incompleto o dañado.';
    if (descripcion.trim().length < MIN) e['descripcion'] = tipo === 'special_workshop' ? `Describí la jornada (niveles, cantidad de cursos o turnos y objetivos) en al menos ${MIN} caracteres.` : `Describí el inconveniente en al menos ${MIN} caracteres.`;
    if (tipo === 'special_workshop') {
      if (!fecha) e['fecha'] = 'Indicá la fecha tentativa de la jornada.';
      else if (fecha <= hoy) e['fecha'] = 'La fecha de la jornada tiene que ser futura.';
    } else if (fecha && fecha < hoy) e['fecha'] = 'La fecha sugerida no puede ser anterior a hoy.';
    return e;
  }

  const ORDEN = ['tipo', 'ejemplar', 'severidad', 'descripcion', 'fecha'];
  const ID: Record<string, string> = { tipo: 'sol-tipo', ejemplar: 'sol-ejemplar', severidad: 'sol-severidad', descripcion: 'sol-descripcion', fecha: 'sol-fecha' };
  const enfocar = (e: Record<string, string>) => {
    const k = ORDEN.find((x) => e[x]);
    if (k) requestAnimationFrame(() => document.getElementById(ID[k]!)?.focus());
  };

  async function enviar(ev?: FormEvent<HTMLFormElement>, confirmar = false): Promise<void> {
    ev?.preventDefault();
    if (!escuela || !tipo) {
      const e = validar();
      setErrores(e);
      enfocar(e);
      return;
    }
    const e = validar();
    setErrores(e);
    setGeneral(null);
    if (Object.keys(e).length > 0) return enfocar(e); // A6: sin perder lo cargado
    if (tipo === 'special_workshop' && sinCupo && !confirmar) return setFueraDeCupo(true); // A5
    setFueraDeCupo(false);
    setEnviando(true);
    try {
      const r = await api.crearSolicitudServicio(escuela, {
        tipo,
        ejemplar_id: fisico ? ejemplar : null,
        severidad: tipo === 'maintenance' ? (severidad || null) : null,
        descripcion: descripcion.trim(),
        fecha: fecha || null,
        confirmar_fuera_de_cupo: confirmar,
      });
      // Paso 12: confirmación y listado de tickets de la institución.
      router.push(`/institucion/ludoteca/servicios?institucion=${escuela}&creada=${r.numero}`);
    } catch (err) {
      if (alExpirar(err)) return;
      if (err instanceof ApiError && err.problema.type === PROBLEMA_CUPO_AGOTADO) {
        setFueraDeCupo(true); // A5 (el cupo se consumió mientras se completaba el formulario)
      } else if (err instanceof ApiError && err.status === 422 && err.problema.errores) {
        const m: Record<string, string> = {};
        for (const x of err.problema.errores) if (typeof x.campo === 'string') m[x.campo] ??= x.mensaje;
        setErrores(m);
        enfocar(m);
      } else if (err instanceof ApiError && err.problema.type === PROBLEMA_EJEMPLAR_PRESTADO) {
        // A3: acceso directo a la devolución (CU-24).
        setGeneral({ texto: err.problema.detail ?? '', enlace: { href: `/institucion/ludoteca/prestamos?institucion=${escuela}&devolver=${ejemplar}`, texto: 'Registrar la devolución' } });
      } else if (err instanceof ApiError && err.status === 409) {
        // A4 (ticket existente) y A1: el detalle trae el número y estado, con el listado a mano.
        setGeneral({ texto: err.problema.detail ?? 'No pudimos registrar la solicitud.', enlace: { href: `/institucion/ludoteca/servicios?institucion=${escuela}`, texto: 'Ver mis solicitudes' } });
      } else {
        // A7: se conserva el texto para reintentar.
        setGeneral({ texto: err instanceof ApiError ? (err.problema.detail ?? 'No pudimos registrar la solicitud.') : 'No pudimos conectar. Tu solicitud sigue acá: intentá nuevamente.' });
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '1.6rem', maxWidth: '720px' }}>
        <p className="eyebrow">Módulo Ludotecas</p>
        <h1 style={{ fontSize: 'clamp(1.6rem, 5vw, 2.3rem)', margin: '0.3rem 0 1rem' }}>Nueva Solicitud</h1>
        <p>
          <Link href={escuela ? `/institucion/ludoteca/servicios?institucion=${escuela}` : '/institucion/ludoteca/servicios'}>Volver a Soporte y Servicios</Link>
        </p>

        {estado === 'cargando' ? <EstadoCarga>Cargando…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar el formulario" /> : null}
        {estado === 'bloqueado' ? <Alerta tipo="aviso">{aviso}</Alerta> : null}

        {estado === 'ok' && form ? (
          <form noValidate onSubmit={(e) => void enviar(e)}>
            {general ? (
              <Alerta tipo="error">
                {general.texto} {general.enlace ? <Link href={general.enlace.href}>{general.enlace.texto}</Link> : null}
              </Alerta>
            ) : null}

            <GrupoOpciones id="sol-tipo" leyenda="Tipo de solicitud" tipo="radio" requerido opciones={TIPOS} valores={tipo ? [tipo] : []} onChange={(v) => setTipo((v[0] as TipoSolicitud) ?? '')} error={errores['tipo']} />

            {tipo === 'special_workshop' && cupo ? (
              <p className="campo__ayuda" style={{ marginTop: '-0.4rem' }}>
                Jornadas del período ({fechaDia(cupo.periodo.desde)} al {fechaDia(cupo.periodo.hasta)}): {cupo.usadas} de {cupo.incluidas} usadas.
              </p>
            ) : null}
            {tipo === 'special_workshop' && sinCupo ? (
              <Alerta tipo="aviso">Tu plan actual no cuenta con jornadas especiales disponibles en este período. Podés enviar la solicitud para que Acalud cotice una jornada adicional o consultar una ampliación.</Alerta>
            ) : null}

            {fisico ? (
              <>
                <Campo id="sol-buscar" etiqueta="Buscar por título o código" type="search" autoComplete="off" spellCheck={false} value={buscar} onChange={(e) => setBuscar(e.target.value)} />
                <Selector id="sol-ejemplar" etiqueta="Ejemplar afectado *" value={ejemplar} onChange={(e) => setEjemplar(e.target.value)} error={errores['ejemplar']}>
                  <option value="">Elegí un ejemplar</option>
                  {visibles.map((e) => {
                    const disponible = e.ubicacion === 'assigned_to_school' && e.ticket_activo === null;
                    const motivo = e.ubicacion === 'on_loan' ? 'prestado' : e.ticket_activo ? `solicitud #${e.ticket_activo.numero} ${ESTADO[e.ticket_activo.estado] ?? e.ticket_activo.estado}` : e.ubicacion !== 'assigned_to_school' ? 'fuera de la escuela' : '';
                    return (
                      <option key={e.id} value={e.id} disabled={!disponible}>
                        {e.titulo} · {e.codigo} · {CONDICION[e.condicion] ?? e.condicion}
                        {motivo ? ` (${motivo})` : ''}
                      </option>
                    );
                  })}
                </Selector>
                {elegido && elegido.ubicacion === 'on_loan' ? (
                  <Alerta tipo="aviso">
                    Primero debés registrar la devolución física del ejemplar en la ludoteca antes de reportar su mantenimiento o reposición.{' '}
                    <Link href={`/institucion/ludoteca/prestamos?institucion=${escuela}&devolver=${elegido.id}`}>Registrar la devolución</Link>
                  </Alerta>
                ) : null}
                {tipo === 'maintenance' ? (
                  <GrupoOpciones
                    id="sol-severidad"
                    leyenda="Estado del ejemplar"
                    tipo="radio"
                    requerido
                    opciones={[
                      { valor: 'incomplete', etiqueta: 'Incompleto: le faltan piezas, pero se puede reparar' },
                      { valor: 'damaged', etiqueta: 'Dañado: no se puede usar en el aula' },
                    ]}
                    valores={severidad ? [severidad] : []}
                    onChange={(v) => setSeveridad((v[0] as 'incomplete' | 'damaged') ?? '')}
                    ayuda="Si queda dañado, no se podrá prestar hasta que Acalud lo atienda."
                    error={errores['severidad']}
                  />
                ) : null}
              </>
            ) : null}

            {tipo ? (
              <>
                <div className="campo">
                  <label className="campo__label" htmlFor="sol-descripcion">
                    {tipo === 'special_workshop' ? 'Descripción de la jornada *' : 'Descripción del inconveniente *'}
                  </label>
                  <textarea
                    id="sol-descripcion"
                    name="descripcion"
                    className="campo__input"
                    rows={4}
                    maxLength={2000}
                    autoComplete="off"
                    value={descripcion}
                    aria-invalid={errores['descripcion'] ? true : undefined}
                    aria-describedby={errores['descripcion'] ? 'sol-descripcion-error' : 'sol-descripcion-ayuda'}
                    onChange={(e) => setDescripcion(e.target.value)}
                  />
                  {errores['descripcion'] ? (
                    <span className="campo__error" id="sol-descripcion-error">
                      {errores['descripcion']}
                    </span>
                  ) : (
                    <span className="campo__ayuda" id="sol-descripcion-ayuda">
                      {tipo === 'special_workshop'
                        ? 'Niveles, cantidad aproximada de cursos o turnos y objetivos. Sin datos de alumnos.'
                        : `Al menos ${MIN} caracteres: qué falta o qué daño tiene.`}
                    </span>
                  )}
                </div>
                <Campo
                  id="sol-fecha"
                  type="date"
                  etiqueta={tipo === 'special_workshop' ? 'Fecha tentativa de la jornada *' : 'Fecha sugerida para coordinar (opcional)'}
                  min={hoyAr()}
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                  error={errores['fecha']}
                />
                <Boton variante="primario" type="submit" cargando={enviando}>
                  Enviar Solicitud
                </Boton>
              </>
            ) : null}
          </form>
        ) : null}

        {/* A5: continuar como solicitud fuera de cupo, o cancelar. */}
        <Dialogo
          abierto={fueraDeCupo}
          onCerrar={() => setFueraDeCupo(false)}
          titulo="Jornada fuera de cupo"
          acciones={
            <>
              <Boton variante="fantasma" onClick={() => setFueraDeCupo(false)}>
                Cancelar
              </Boton>
              <Boton variante="primario" cargando={enviando} onClick={() => void enviar(undefined, true)}>
                Enviar fuera de cupo
              </Boton>
            </>
          }
        >
          <p>Tu plan actual no cuenta con jornadas especiales disponibles en este período. Podés enviar la solicitud para que Acalud cotice una jornada adicional o consultar una ampliación.</p>
        </Dialogo>
      </main>
    </>
  );
}
