'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, EstadoCarga, EstadoError, Selector } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type CampoPi, type CuestionarioPi, type VersionPi } from '@/lib/api';
import { fechaHora } from '@/lib/cotizaciones';
import { aBorrador, type Borrador, ETIQUETA_TIPO, NUCLEO_FIJO } from './comun';
import { EditorCuestionario } from './editor';

const VOLVER = '/institucion/ludoteca/cuestionario';

function ListaCampos({ campos }: { campos: CampoPi[] }) {
  if (campos.length === 0) return <p className="campo__ayuda">Sin campos propios: solo el núcleo fijo.</p>;
  return (
    <ol>
      {campos.map((c) => (
        <li key={c.clave}>
          {c.etiqueta} <span className="campo__ayuda">· {ETIQUETA_TIPO[c.tipo]}{c.opciones ? ` (${c.opciones.join(', ')})` : ''} · {c.obligatorio ? 'Obligatorio' : 'Opcional'}</span>
        </li>
      ))}
    </ol>
  );
}

/** CU-25 (v2) · Configuración del PI — Cuestionario de Sesiones (Encargado). */
export default function CuestionarioPage() {
  const router = useRouter();
  const [escuela, setEscuela] = useState<string | null>(null);
  const [vista, setVista] = useState<CuestionarioPi | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'sin-permiso'>('cargando');
  const [aviso, setAviso] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [edicion, setEdicion] = useState(0);
  const [historial, setHistorial] = useState('');
  const [anterior, setAnterior] = useState<(VersionPi & { campos: CampoPi[] }) | null>(null);

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/login?volver=${VOLVER}`); // A7: a CU-02
        return true;
      }
      return false;
    },
    [router],
  );

  const cargar = useCallback(
    async (inst: string): Promise<CuestionarioPi | null> => {
      try {
        const v = await api.cuestionarioPi(inst);
        setVista(v);
        setEstado('ok');
        return v;
      } catch (err) {
        if (alExpirar(err)) return null;
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setAviso(err.problema.detail ?? 'Solo el Encargado Institucional puede parametrizar el seguimiento del PI.'); // A1
          setEstado('sin-permiso');
        } else setEstado('error');
        return null;
      }
    },
    [alExpirar],
  );

  useEffect(() => {
    const pedida = new URLSearchParams(window.location.search).get('institucion');
    api
      .misMembresias()
      .then((r) => {
        const propia = r.escuelas.find((e) => e.id === pedida) ?? r.escuelas.find((e) => e.rol === 'encargado');
        if (!propia) {
          setAviso('Solo el Encargado Institucional puede parametrizar el seguimiento del PI.');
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

  function editar(b: Borrador): void {
    setExito(null);
    setBorrador(b);
    setEdicion((n) => n + 1);
    requestAnimationFrame(() => document.getElementById('pi-titulo')?.focus());
  }

  // A6: una versión anterior, solo lectura.
  async function verAnterior(id: string): Promise<void> {
    setHistorial(id);
    setAnterior(null);
    if (!id || !escuela) return;
    try {
      setAnterior(await api.versionPi(escuela, id));
    } catch (err) {
      if (!alExpirar(err)) setAviso('No pudimos cargar esa versión.');
    }
  }

  const activa = vista?.activa ?? null;

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '1.6rem', maxWidth: '900px' }}>
        <p className="eyebrow">Módulo Ludotecas</p>
        <h1 style={{ fontSize: 'clamp(1.6rem, 5vw, 2.3rem)', margin: '0.3rem 0 1rem', textWrap: 'balance' }}>Configuración del PI — Cuestionario de Sesiones</h1>
        <p>
          <Link href="/institucion/ludoteca">Volver al catálogo</Link>
        </p>

        {estado === 'cargando' ? <EstadoCarga>Cargando…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar el cuestionario" /> : null}
        {estado === 'sin-permiso' ? <Alerta tipo="aviso">{aviso}</Alerta> : null}
        {exito ? <Alerta tipo="ok">{exito}</Alerta> : null}

        {estado === 'ok' && vista && escuela ? (
          <>
            {/* RN-02: aviso normativo obligatorio. */}
            <Alerta tipo="aviso">
              Por el Decreto 2299/11 y la Ley 25.326 está prohibido solicitar nombres, DNI o diagnósticos clínicos de estudiantes. Formulá las preguntas a nivel grupo o curso.
            </Alerta>

            <section aria-labelledby="t-nucleo" className="tarjeta" style={{ marginBottom: '1rem' }}>
              <h2 id="t-nucleo" style={{ fontSize: '1.2rem', marginTop: 0 }}>
                Núcleo fijo de Acalud
              </h2>
              <p className="campo__ayuda">Siempre presente en cada sesión, para que el dashboard sea comparable. No se puede editar.</p>
              <ul>
                {NUCLEO_FIJO.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </section>

            <section aria-labelledby="t-vigente" className="tarjeta" style={{ marginBottom: '1rem' }}>
              <h2 id="t-vigente" style={{ fontSize: '1.2rem', marginTop: 0 }}>
                {activa ? `Versión vigente: v${activa.version} — ${activa.titulo}` : 'Tu escuela todavía no tiene un cuestionario'}
              </h2>
              {activa ? (
                <>
                  <p className="campo__ayuda">
                    Publicada el {fechaHora(activa.creada_en)}
                    {activa.autor ? ` por ${activa.autor}` : ''} · {activa.sesiones} {activa.sesiones === 1 ? 'sesión registrada' : 'sesiones registradas'}
                  </p>
                  <ListaCampos campos={activa.campos} />
                </>
              ) : null}
              {!borrador ? (
                <Boton variante="primario" onClick={() => editar(activa ? aBorrador(activa.titulo, activa.campos) : { titulo: '', campos: [] })}>
                  {activa ? 'Crear nueva versión / Editar cuestionario' : 'Empezar desde cero'}
                </Boton>
              ) : null}
            </section>

            {/* A2: plantillas sugeridas mientras siga la base automática. */}
            {vista.sugeridas.length > 0 && !borrador ? (
              <section aria-labelledby="t-sugeridas" className="tarjeta" style={{ marginBottom: '1rem' }}>
                <h2 id="t-sugeridas" style={{ fontSize: '1.2rem', marginTop: 0 }}>
                  Empezá desde una plantilla sugerida por Acalud
                </h2>
                <p className="campo__ayuda">Indicadores típicos de habilidades blandas y clima áulico. Podés editarla antes de publicar.</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
                  {vista.sugeridas.map((s) => (
                    <Boton key={s.nivel} variante="fantasma" onClick={() => editar(aBorrador(s.titulo, s.campos))}>
                      Nivel {s.nivel}
                    </Boton>
                  ))}
                </div>
              </section>
            ) : null}

            {borrador ? (
              <EditorCuestionario
                key={edicion}
                escuela={escuela}
                versionBase={activa?.version ?? null}
                inicial={borrador}
                alExpirar={alExpirar}
                onCancelar={() => setBorrador(null)}
                onDesactualizado={async () => (await cargar(escuela))?.activa?.version ?? null}
                onPublicado={(n) => {
                  setBorrador(null);
                  // Paso 11, texto del CU.
                  setExito(`¡Cuestionario del PI v${n} publicado! Todos los docentes verán esta versión a partir de su próxima carga de sesión, conservando intacto el historial anterior.`);
                  void cargar(escuela);
                  window.scrollTo({ top: 0 });
                }}
              />
            ) : null}

            {/* A6: historial de versiones (solo lectura). */}
            {vista.versiones.some((v) => !v.activa) ? (
              <section aria-labelledby="t-historial" style={{ marginTop: '1.6rem' }}>
                <h2 id="t-historial" style={{ fontSize: '1.2rem' }}>
                  Historial de versiones
                </h2>
                <Selector id="pi-historial" etiqueta="Versión anterior" value={historial} onChange={(e) => void verAnterior(e.target.value)}>
                  <option value="">Elegí una versión</option>
                  {vista.versiones
                    .filter((v) => !v.activa)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        v{v.version} — {v.titulo}
                      </option>
                    ))}
                </Selector>
                {anterior ? (
                  <div className="tarjeta" aria-live="polite">
                    <p style={{ marginTop: 0 }}>
                      <strong>
                        v{anterior.version} — {anterior.titulo}
                      </strong>{' '}
                      <span className="campo__ayuda">
                        · {fechaHora(anterior.creada_en)} · {anterior.sesiones} {anterior.sesiones === 1 ? 'sesión registrada' : 'sesiones registradas'}
                      </span>
                    </p>
                    <ListaCampos campos={anterior.campos} />
                    {!borrador ? (
                      <Boton variante="fantasma" onClick={() => editar(aBorrador(anterior.titulo, anterior.campos))}>
                        Clonar como nueva versión
                      </Boton>
                    ) : null}
                  </div>
                ) : null}
              </section>
            ) : null}
          </>
        ) : null}
      </main>
    </>
  );
}
