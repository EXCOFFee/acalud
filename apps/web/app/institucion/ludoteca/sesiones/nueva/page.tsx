'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, EstadoCarga, EstadoError, Selector } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type FormularioSesion, PROBLEMA_SESIONES_CERRADAS, PROBLEMA_SIN_PRESTAMOS, type ValorRespuestaPi } from '@/lib/api';
import { fechaHora } from '@/lib/cotizaciones';
import { useCambiosSinGuardar } from '@/lib/sesion-local';
import { Estrellas } from './estrellas';
import { PreguntaPi } from './pregunta-pi';

const VOLVER = '/institucion/ludoteca/sesiones/nueva';
const fechaAr = (d: Date): string => d.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const vacia = (v: ValorRespuestaPi | undefined): boolean => v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

interface Nucleo {
  fecha: string;
  curso: string;
  alumnos: string;
  duracion: string;
  satisfaccion: number | null;
}

/** CU-26 (v2) · Cargar Sesión de Uso: núcleo fijo + preguntas del PI de la escuela, mobile-first. */
export default function NuevaSesionPage() {
  const router = useRouter();
  const [escuela, setEscuela] = useState<string | null>(null);
  const [form, setForm] = useState<FormularioSesion | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'bloqueado'>('cargando');
  const [bloqueo, setBloqueo] = useState<{ texto: string; enlace: { href: string; texto: string } | null } | null>(null);

  const [prestamo, setPrestamo] = useState('');
  const [n, setN] = useState<Nucleo>({ fecha: fechaAr(new Date()), curso: '', alumnos: '', duracion: '', satisfaccion: null });
  const [respuestas, setRespuestas] = useState<Record<string, ValorRespuestaPi>>({});
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [guardada, setGuardada] = useState<{ versionActualizada: boolean } | null>(null);
  // Idempotency-Key: una por intento de carga; los reintentos del mismo intento la reusan (A7).
  const [clave, setClave] = useState(() => crypto.randomUUID());

  // CU-03 A1: con datos cargados y sin guardar, cerrar sesión pide confirmación.
  const sucio =
    guardada === null &&
    (prestamo !== '' || n.curso !== '' || n.alumnos !== '' || n.duracion !== '' || n.satisfaccion !== null || Object.keys(respuestas).length > 0);
  useCambiosSinGuardar(sucio);

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/login?volver=${encodeURIComponent(VOLVER)}`); // A7: a CU-02
        return true;
      }
      return false;
    },
    [router],
  );

  const elegirPrestamo = useCallback((f: FormularioSesion, id: string) => {
    setPrestamo(id);
    const p = f.prestamos.find((x) => x.id === id);
    if (p) setN((x) => ({ ...x, curso: p.curso })); // paso 4: precarga el curso del préstamo
  }, []);

  const cargar = useCallback(
    async (inst: string, preseleccion: string | null): Promise<void> => {
      try {
        const f = await api.formularioSesion(inst);
        setForm(f);
        const habilitados = f.prestamos.filter((p) => p.habilitado);
        if (habilitados.length === 0) {
          // A6: suscripción cerrada (o préstamos viejos): solo lectura.
          setBloqueo({
            texto: 'No tenés préstamos con la carga de sesiones habilitada: la suscripción ya está cerrada o los préstamos tienen más de 60 días. Podés consultar tus sesiones registradas.',
            enlace: { href: '/mis-sesiones', texto: 'Ver Mis Sesiones' },
          });
          setEstado('bloqueado');
          return;
        }
        const inicial = habilitados.find((p) => p.id === preseleccion) ?? (habilitados.length === 1 ? habilitados[0] : undefined);
        if (inicial) elegirPrestamo(f, inicial.id);
        setEstado('ok');
      } catch (err) {
        if (alExpirar(err)) return;
        if (err instanceof ApiError && err.problema.type === PROBLEMA_SIN_PRESTAMOS) {
          setBloqueo({ texto: err.problema.detail ?? '', enlace: { href: '/institucion/ludoteca', texto: 'Ver el catálogo de la ludoteca' } }); // A1
          setEstado('bloqueado');
        } else if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setBloqueo({ texto: err.problema.detail ?? 'No tenés acceso a la ludoteca de esta escuela.', enlace: null }); // A1
          setEstado('bloqueado');
        } else setEstado('error');
      }
    },
    [alExpirar, elegirPrestamo],
  );

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    api
      .misMembresias()
      .then((r) => {
        const propia = r.escuelas.find((e) => e.id === qs.get('institucion')) ?? r.escuelas[0];
        if (!propia) {
          setBloqueo({ texto: 'Para cargar sesiones tenés que ser parte del plantel de una escuela con ludoteca.', enlace: { href: '/invitaciones', texto: 'Ver mis invitaciones' } });
          setEstado('bloqueado');
          return;
        }
        setEscuela(propia.id);
        void cargar(propia.id, qs.get('prestamo'));
      })
      .catch((err: unknown) => {
        if (!alExpirar(err)) setEstado('error');
      });
  }, [cargar, alExpirar]);

  const elegido = form?.prestamos.find((p) => p.id === prestamo) ?? null;
  const retiro = elegido ? fechaAr(new Date(elegido.desde)) : undefined;

  /** Paso 6: validación en pantalla (el servidor revalida todo, A3). */
  function validar(): Record<string, string> {
    const e: Record<string, string> = {};
    const hoy = fechaAr(new Date());
    if (!prestamo) e['prestamo'] = 'Elegí el préstamo o juego utilizado.';
    if (!n.fecha) e['fecha'] = 'Ingresá la fecha de la sesión.';
    else if (n.fecha > hoy) e['fecha'] = 'La fecha de la sesión no puede ser futura.';
    else if (retiro && n.fecha < retiro) e['fecha'] = 'La fecha de la sesión no puede ser anterior al retiro del juego.';
    if (n.curso.trim() === '') e['curso'] = 'Ingresá el curso o la división.';
    const alumnos = Number(n.alumnos);
    if (!/^\d+$/.test(n.alumnos) || alumnos < 1 || alumnos > 200) e['alumnos'] = 'La cantidad aproximada de alumnos debe ser un número entero entre 1 y 200.';
    const duracion = Number(n.duracion);
    if (!/^\d+$/.test(n.duracion) || duracion < 1 || duracion > 480) e['duracion'] = 'La duración debe ser un número entero de minutos entre 1 y 480.';
    if (n.satisfaccion === null) e['satisfaccion'] = 'Elegí la satisfacción general, de 1 a 5 estrellas.';
    for (const c of form?.plantilla.campos ?? []) {
      if (c.obligatorio && vacia(respuestas[c.id])) e[c.id] = `Respondé «${c.etiqueta}»: es obligatoria para el Proyecto Institucional.`;
    }
    return e;
  }

  const ORDEN_NUCLEO = ['prestamo', 'fecha', 'curso', 'alumnos', 'duracion', 'satisfaccion'];
  function enfocarPrimerError(e: Record<string, string>): void {
    const primero = [...ORDEN_NUCLEO, ...(form?.plantilla.campos ?? []).map((c) => c.id)].find((k) => e[k]);
    if (!primero) return;
    const id = ORDEN_NUCLEO.includes(primero) ? `ses-${primero}` : `pi-${primero}`;
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  }

  async function guardar(ev: FormEvent<HTMLFormElement>): Promise<void> {
    ev.preventDefault();
    if (!escuela || !form) return;
    const e = validar();
    setErrores(e);
    setGeneral(null);
    if (Object.keys(e).length > 0) return enfocarPrimerError(e); // A3: sin perder lo cargado
    setEnviando(true);
    try {
      const r = await api.guardarSesion(
        escuela,
        {
          prestamo_id: prestamo,
          plantilla_id: form.plantilla.id,
          fecha: n.fecha,
          curso: n.curso.trim(),
          alumnos: Number(n.alumnos),
          duracion: Number(n.duracion),
          satisfaccion: n.satisfaccion!,
          respuestas: form.plantilla.campos.filter((c) => !vacia(respuestas[c.id])).map((c) => ({ campo_id: c.id, valor: respuestas[c.id] ?? null })),
        },
        clave,
      );
      setGuardada({ versionActualizada: r.version_actualizada });
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (alExpirar(err)) return;
      if (err instanceof ApiError && err.problema.type === PROBLEMA_SESIONES_CERRADAS) {
        setGeneral(err.problema.detail ?? null); // A6
      } else if (err instanceof ApiError && err.status === 422 && err.problema.errores) {
        const mapa: Record<string, string> = {};
        for (const x of err.problema.errores) {
          if (typeof x.campo === 'string') mapa[x.campo] ??= x.mensaje;
          else setGeneral(x.mensaje);
        }
        setErrores(mapa);
        enfocarPrimerError(mapa);
      } else {
        // A7: se conservan las respuestas; el reintento usa la misma clave y no duplica.
        setGeneral(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos guardar la sesión.') : 'No pudimos conectar. Tus respuestas siguen acá: intentá nuevamente.');
      }
    } finally {
      setEnviando(false);
    }
  }

  /** A4: otra sesión con el mismo préstamo (nuevo intento, nueva clave). */
  function otraConEsteprestamo(): void {
    setGuardada(null);
    setRespuestas({});
    setErrores({});
    setN((x) => ({ fecha: fechaAr(new Date()), curso: x.curso, alumnos: '', duracion: '', satisfaccion: null }));
    setClave(crypto.randomUUID());
    if (escuela) void cargar(escuela, prestamo);
    requestAnimationFrame(() => document.getElementById('ses-fecha')?.focus());
  }

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '1.6rem', maxWidth: '640px' }}>
        <p className="eyebrow">Módulo Ludotecas</p>
        <h1 style={{ fontSize: 'clamp(1.6rem, 5vw, 2.3rem)', margin: '0.3rem 0 1rem' }}>Cargar Sesión de Uso</h1>

        {estado === 'cargando' ? <EstadoCarga>Cargando…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar el formulario" /> : null}
        {estado === 'bloqueado' && bloqueo ? (
          <Alerta tipo="aviso">
            {bloqueo.texto} {bloqueo.enlace ? <Link href={bloqueo.enlace.href}>{bloqueo.enlace.texto}</Link> : null}
          </Alerta>
        ) : null}

        {guardada ? (
          // Paso 9 / A5: textos del CU.
          <div className="tarjeta" role="status">
            <Alerta tipo="ok">
              {guardada.versionActualizada
                ? 'Sesión guardada. Para tu próxima carga verás una versión actualizada del cuestionario institucional.'
                : '¡Sesión registrada con éxito! Ya suma al seguimiento del Proyecto Institucional'}
            </Alerta>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
              <Boton variante="primario" onClick={otraConEsteprestamo}>
                Cargar otra sesión con este préstamo
              </Boton>
              <Boton variante="fantasma" href={escuela ? `/mis-sesiones?institucion=${escuela}` : '/mis-sesiones'}>
                Ver Mis Sesiones
              </Boton>
            </div>
          </div>
        ) : null}

        {estado === 'ok' && form && !guardada ? (
          <form noValidate onSubmit={(e) => void guardar(e)}>
            {/* RN-02: recordatorio discreto. */}
            <p className="campo__ayuda">Registrá datos del grupo: no incluyas nombres ni datos clínicos de alumnos.</p>
            {general ? <Alerta tipo="error">{general}</Alerta> : null}

            <fieldset className="tarjeta seccion-sesion">
              <legend>Datos de la sesión</legend>
              <Selector id="ses-prestamo" etiqueta="Préstamo / Juego utilizado *" value={prestamo} onChange={(e) => elegirPrestamo(form, e.target.value)} error={errores['prestamo']}>
                <option value="">Elegí el juego que usaste</option>
                {form.prestamos
                  .filter((p) => p.habilitado)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.titulo} · {p.codigo} · retirado {fechaHora(p.desde)}
                      {p.devuelto_en ? ' (devuelto)' : ''}
                    </option>
                  ))}
              </Selector>
              {elegido && elegido.sesiones > 0 ? (
                <p className="campo__ayuda" style={{ marginTop: '-0.4rem' }}>
                  Ya cargaste {elegido.sesiones} {elegido.sesiones === 1 ? 'sesión' : 'sesiones'} con este préstamo.
                </p>
              ) : null}
              <Campo id="ses-fecha" type="date" etiqueta="Fecha de la sesión *" value={n.fecha} max={fechaAr(new Date())} min={retiro} onChange={(e) => setN((x) => ({ ...x, fecha: e.target.value }))} error={errores['fecha']} />
              <Campo id="ses-curso" etiqueta="Curso / División *" maxLength={80} autoComplete="off" value={n.curso} onChange={(e) => setN((x) => ({ ...x, curso: e.target.value }))} error={errores['curso']} />
              <div className="fila-sesion">
                <Campo
                  id="ses-alumnos"
                  etiqueta="Alumnos (aprox.) *"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  enterKeyHint="next"
                  value={n.alumnos}
                  onChange={(e) => setN((x) => ({ ...x, alumnos: e.target.value.replace(/\D/g, '') }))}
                  error={errores['alumnos']}
                />
                <Campo
                  id="ses-duracion"
                  etiqueta="Duración (minutos) *"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  enterKeyHint="next"
                  value={n.duracion}
                  onChange={(e) => setN((x) => ({ ...x, duracion: e.target.value.replace(/\D/g, '') }))}
                  error={errores['duracion']}
                />
              </div>
              <Estrellas id="ses-satisfaccion" leyenda="Satisfacción general con la experiencia" valor={n.satisfaccion} onChange={(v) => setN((x) => ({ ...x, satisfaccion: v }))} error={errores['satisfaccion']} />
            </fieldset>

            {form.plantilla.campos.length > 0 ? (
              <fieldset className="tarjeta seccion-sesion">
                <legend>Indicadores del Proyecto Institucional</legend>
                {form.plantilla.campos.map((c) => (
                  <PreguntaPi
                    key={c.id}
                    campo={c}
                    valor={respuestas[c.id] ?? null}
                    onChange={(v) => setRespuestas((x) => ({ ...x, [c.id]: v }))}
                    error={errores[c.id]}
                  />
                ))}
              </fieldset>
            ) : null}

            <Boton variante="primario" type="submit" bloque cargando={enviando}>
              Guardar Sesión
            </Boton>
          </form>
        ) : null}
      </main>
    </>
  );
}
