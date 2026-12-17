'use client';

import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, Selector } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { hayConexion, SIN_CONEXION_PRESTAMOS, useConexion } from '@/lib/conexion';
import { ES_MOVIL } from '@/lib/plataforma';
import { api, ApiError, type FormularioPrestamo, type PrestamoAbierto, PROBLEMA_EJEMPLAR_INCOMPLETO, PROBLEMA_EJEMPLAR_NO_DISPONIBLE } from '@/lib/api';
import { GestionPrestamos } from './devoluciones';

const VOLVER = '/institucion/ludoteca/prestamos';

/** CU-23 / CU-24 (v2) · Préstamos de Ludoteca: salida física, préstamos activos, devoluciones e historial (Encargado). */
export default function PrestamosPage() {
  const router = useRouter();
  const [escuela, setEscuela] = useState<string | null>(null);
  const [form, setForm] = useState<FormularioPrestamo | null>(null);
  const [abiertos, setAbiertos] = useState<PrestamoAbierto[]>([]);
  const [cerrados, setCerrados] = useState<PrestamoAbierto[]>([]);
  const [devolver, setDevolver] = useState<string | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'sin-permiso'>('cargando');
  const [aviso, setAviso] = useState<string | null>(null);

  const [buscar, setBuscar] = useState('');
  const [ejemplar, setEjemplar] = useState('');
  const [docente, setDocente] = useState('');
  const [curso, setCurso] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [servicio, setServicio] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [confirmarIncompleto, setConfirmarIncompleto] = useState<string | null>(null);
  const enLinea = useConexion(); // RNFM-03

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/login?volver=${VOLVER}`); // A7
        return true;
      }
      return false;
    },
    [router],
  );

  const cargar = useCallback(async (inst: string): Promise<void> => {
    try {
      const [f, a, c] = await Promise.all([api.formularioPrestamo(inst), api.prestamos(inst, 'abiertos'), api.prestamos(inst, 'cerrados')]);
      setForm(f);
      setAbiertos(a.prestamos);
      setCerrados(c.prestamos);
      setEstado('ok');
    } catch (err) {
      if (alExpirar(err)) return;
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
        setAviso(err.problema.detail ?? 'Solo el Encargado de Ludoteca puede registrar salidas físicas.'); // A1
        setEstado('sin-permiso');
      } else setEstado('error');
    }
  }, [alExpirar]);

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    setEjemplar(qs.get('ejemplar') ?? ''); // acceso con el ejemplar preseleccionado desde la ficha (CU-22)
    setDevolver(qs.get('devolver')); // CU-24 paso 1: "Registrar Devolución" desde la ficha
    api
      .misMembresias()
      .then((r) => {
        const pedida = qs.get('institucion');
        const propia = r.escuelas.find((e) => e.id === pedida) ?? r.escuelas.find((e) => e.rol === 'encargado');
        if (!propia) {
          setAviso('Solo el Encargado de Ludoteca puede registrar salidas físicas.');
          setEstado('sin-permiso');
          return;
        }
        setEscuela(propia.id);
        void cargar(propia.id);
      })
      .catch((err: unknown) => {
        if (!alExpirar(err)) setEstado('error');
      });
  }, [cargar, alExpirar]);

  // Paso 3: buscador por título o código.
  const ejemplaresFiltrados = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return (form?.ejemplares ?? []).filter((e) => !q || e.titulo.toLowerCase().includes(q) || e.codigo.toLowerCase().includes(q) || e.id === ejemplar);
  }, [form, buscar, ejemplar]);

  async function enviar(confirmar: boolean, e?: FormEvent<HTMLFormElement>): Promise<void> {
    e?.preventDefault();
    if (!escuela) return;
    // Paso 5 / A6: los tres campos, sin limpiar lo ya elegido.
    if (!ejemplar) return setError('Elegí el ejemplar a entregar.');
    if (!docente) return setError('Elegí el docente que retira el juego.');
    if (curso.trim() === '') return setError('Ingresá el curso o la división.');
    // RNFM-03 (V103): sin red no se intenta; lo elegido queda en pantalla para reintentar.
    if (!(await hayConexion())) {
      setConfirmarIncompleto(null);
      return setError(SIN_CONEXION_PRESTAMOS);
    }
    setError(null);
    setEnviando(true);
    try {
      const r = await api.registrarPrestamo(escuela, { ejemplar_id: ejemplar, docente_miembro_id: docente, curso: curso.trim(), confirmar_incompleto: confirmar });
      setConfirmarIncompleto(null);
      // Paso 10, texto del CU.
      setServicio(null);
      setExito(`Préstamo registrado: ${r.titulo} (${r.codigo}) entregado a ${r.docente} para ${r.curso}`);
      setEjemplar('');
      setCurso('');
      await cargar(escuela);
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (alExpirar(err)) return;
      if (err instanceof ApiError && err.problema.type === PROBLEMA_EJEMPLAR_INCOMPLETO) {
        setConfirmarIncompleto(err.problema.detail ?? 'El ejemplar tiene un faltante menor.'); // A2
      } else {
        setConfirmarIncompleto(null);
        setError(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos registrar el préstamo.') : 'No pudimos conectar. Intentá nuevamente.');
        if (err instanceof ApiError && err.problema.type === PROBLEMA_EJEMPLAR_NO_DISPONIBLE) {
          setEjemplar('');
          await cargar(escuela); // A3: refresca las copias disponibles
        }
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '1.6rem' }}>
        <p className="eyebrow">Módulo Ludotecas</p>
        <h1 style={{ fontSize: 'clamp(1.6rem, 5vw, 2.3rem)', margin: '0.3rem 0 1rem' }}>Préstamos de Ludoteca</h1>
        <p>
          <Link href="/institucion/ludoteca">Volver al catálogo</Link>
        </p>

        {estado === 'cargando' ? <EstadoCarga>Cargando…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar los préstamos" /> : null}
        {estado === 'sin-permiso' ? <Alerta tipo="aviso">{aviso}</Alerta> : null}
        {estado === 'ok' && !enLinea && error !== SIN_CONEXION_PRESTAMOS ? <Alerta tipo="aviso">{SIN_CONEXION_PRESTAMOS}</Alerta> : null}
        {exito ? (
          <Alerta tipo="ok">
            {exito}
            {servicio ? (
              <>
                {' '}
                <Boton variante="primario" href={servicio}>
                  Solicitar Mantenimiento / Reposición a Acalud
                </Boton>
              </>
            ) : null}
          </Alerta>
        ) : null}

        {estado === 'ok' && form ? (
          !form.prestamos_habilitados ? (
            // A1: suscripción no activa.
            <Alerta tipo="aviso">
              No se pueden registrar préstamos: {form.estado_suscripcion === 'past_due' ? 'la suscripción está en mora' : form.estado_suscripcion === null ? 'la escuela no tiene una ludoteca activa' : 'la suscripción no está activa'}.
            </Alerta>
          ) : form.ejemplares.length === 0 ? (
            // A5
            <Alerta tipo="aviso">Todos los ejemplares están prestados o en mantenimiento. Revisá los préstamos abiertos.</Alerta>
          ) : (
            <form noValidate aria-labelledby="t-salida" className="tarjeta" onSubmit={(e) => void enviar(false, e)}>
              <h2 id="t-salida" style={{ fontSize: '1.2rem', marginTop: 0 }}>
                Registrar Préstamo Físico
              </h2>
              {error ? <Alerta tipo="error">{error}</Alerta> : null}
              <Campo id="pre_buscar" etiqueta="Buscar ejemplar por título o código" type="search" autoComplete="off" spellCheck={false} value={buscar} onChange={(e) => setBuscar(e.target.value)} />
              <Selector id="pre_ejemplar" name="ejemplar" etiqueta="Ejemplar *" value={ejemplar} onChange={(e) => setEjemplar(e.target.value)}>
                <option value="">Elegí un ejemplar en estantería</option>
                {ejemplaresFiltrados.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.titulo} · {x.codigo}
                    {x.condicion === 'incomplete' ? ' (faltante menor)' : ''}
                  </option>
                ))}
              </Selector>
              <Selector id="pre_docente" name="docente" etiqueta="Docente que retira *" value={docente} onChange={(e) => setDocente(e.target.value)}>
                <option value="">Elegí un docente</option>
                {form.docentes.map((d) => (
                  <option key={d.miembro_id} value={d.miembro_id}>
                    {d.nombre ?? d.email}
                    {d.rol === 'encargado' ? ' (encargado)' : ''}
                  </option>
                ))}
              </Selector>
              {form.docentes.length === 1 ? (
                <p className="campo__ayuda" style={{ marginTop: '-0.4rem' }}>
                  Todavía no hay otros docentes activos.{' '}
                  {ES_MOVIL ? (
                    'Podés invitarlos desde el Plantel Docente, en la web de Acalud.'
                  ) : (
                    <>
                      Podés <Link href="/institucion/plantel">invitarlos desde el Plantel Docente</Link>.
                    </>
                  )}
                </p>
              ) : null}
              <Campo
                id="pre_curso"
                name="curso"
                etiqueta="Curso / División *"
                maxLength={80}
                autoComplete="off"
                placeholder="Ej.: 4° A Primaria…"
                ayuda="No ingreses nombres ni datos de alumnos: solo el curso o la división."
                value={curso}
                onChange={(e) => setCurso(e.target.value)}
              />
              <Boton variante="primario" type="submit" cargando={enviando}>
                Confirmar Salida Física
              </Boton>
            </form>
          )
        ) : null}

        {estado === 'ok' && escuela ? (
          <GestionPrestamos
            escuela={escuela}
            abiertos={abiertos}
            cerrados={cerrados}
            ejemplarADevolver={devolver}
            recargar={() => cargar(escuela)}
            alExpirar={alExpirar}
            onExito={(m, s) => {
              setExito(m);
              setServicio(s ?? null);
              window.scrollTo({ top: 0 });
            }}
          />
        ) : null}

        {/* A2: confirmación del faltante menor. */}
        <Dialogo
          abierto={confirmarIncompleto !== null}
          onCerrar={() => setConfirmarIncompleto(null)}
          titulo="Ejemplar con faltante menor"
          acciones={
            <>
              <Boton variante="fantasma" autoFocus onClick={() => setConfirmarIncompleto(null)}>
                Elegir otro ejemplar
              </Boton>
              <Boton variante="primario" cargando={enviando} onClick={() => void enviar(true)}>
                Entregar igual
              </Boton>
            </>
          }
        >
          <p>{confirmarIncompleto}</p>
        </Dialogo>
      </main>
    </>
  );
}
