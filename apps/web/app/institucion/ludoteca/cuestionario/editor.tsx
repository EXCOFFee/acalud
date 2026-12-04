'use client';

import { type FormEvent, useRef, useState } from 'react';
import { Alerta, Boton, Campo, Dialogo, Interruptor, Selector } from '@/components/ui';
import { api, ApiError, PROBLEMA_CAMPO_PI_PROHIBIDO, PROBLEMA_VERSION_PI_DESACTUALIZADA, type TipoCampoPi } from '@/lib/api';
import { aCampoPi, type Borrador, type CampoBorrador, claveDesde, esSeleccion, LIMITE_SUGERIDO, nuevoUid, TIPOS, validar } from './comun';
import { VistaPreviaDocente } from './vista-previa';

interface Props {
  escuela: string;
  /** A7: versión vigente sobre la que se edita (null = primera configuración). */
  versionBase: number | null;
  inicial: Borrador;
  onPublicado: (version: number) => void;
  onCancelar: () => void;
  /** A7: refresca la versión vigente sin perder el borrador. */
  onDesactualizado: () => Promise<number | null>;
  alExpirar: (err: unknown) => boolean;
}

/** CU-25 pasos 5–11 · Bloque 2: campos personalizados del PI (borrador de la nueva versión). */
export function EditorCuestionario({ escuela, versionBase, inicial, onPublicado, onCancelar, onDesactualizado, alExpirar }: Props) {
  const [b, setB] = useState<Borrador>(inicial);
  const [base, setBase] = useState(versionBase);
  const [declaracion, setDeclaracion] = useState(false);
  const [previa, setPrevia] = useState(false);
  const [porCampo, setPorCampo] = useState<Record<string, string[]>>({});
  const [generales, setGenerales] = useState<string[]>([]);
  const [confirmarNucleo, setConfirmarNucleo] = useState(false);
  const [desactualizado, setDesactualizado] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const refEstado = useRef<HTMLParagraphElement>(null);

  const cambiar = (uid: string, parche: Partial<CampoBorrador>) => setB((x) => ({ ...x, campos: x.campos.map((c) => (c.uid === uid ? { ...c, ...parche } : c)) }));

  function agregar(): void {
    const uid = nuevoUid();
    setB((x) => ({ ...x, campos: [...x.campos, { uid, clave: '', etiqueta: '', tipo: 'scale_1_5', obligatorio: false, claveManual: false, opcionesTexto: '' }] }));
    requestAnimationFrame(() => document.getElementById(`pi-etiqueta-${uid}`)?.focus());
  }

  function quitar(i: number): void {
    const c = b.campos[i]!;
    setB((x) => ({ ...x, campos: x.campos.filter((y) => y.uid !== c.uid) }));
    anunciar(`Campo «${c.etiqueta || i + 1}» quitado.`);
    requestAnimationFrame(() => document.getElementById('pi-agregar')?.focus());
  }

  /** MWG dynamic-sort: mueve el nodo (lista con key estable), deja el foco en el control y anuncia una vez. */
  function mover(i: number, delta: -1 | 1): void {
    const j = i + delta;
    if (j < 0 || j >= b.campos.length) return;
    const c = b.campos[i]!;
    setB((x) => {
      const campos = [...x.campos];
      [campos[i], campos[j]] = [campos[j]!, campos[i]!];
      return { ...x, campos };
    });
    anunciar(`«${c.etiqueta || `Campo ${i + 1}`}» ahora está en la posición ${j + 1} de ${b.campos.length}.`);
    const destino = j === 0 ? 'bajar' : j === b.campos.length - 1 ? 'subir' : delta === -1 ? 'subir' : 'bajar';
    requestAnimationFrame(() => document.getElementById(`pi-${destino}-${c.uid}`)?.focus());
  }

  function anunciar(m: string): void {
    if (refEstado.current) refEstado.current.textContent = m;
  }

  function enfocarPrimerError(errs: Record<string, string[]>, gens: string[]): void {
    const uid = b.campos.find((c) => errs[c.uid]?.length)?.uid;
    requestAnimationFrame(() => document.getElementById(uid ? `pi-campo-${uid}` : gens.length ? 'pi-errores' : 'pi-titulo')?.focus());
  }

  async function publicar(e?: FormEvent<HTMLFormElement>, soloNucleo = false): Promise<void> {
    e?.preventDefault();
    const v = validar(b, declaracion);
    setPorCampo(v.porCampo);
    setGenerales(v.generales);
    if (Object.keys(v.porCampo).length > 0 || v.generales.length > 0) return enfocarPrimerError(v.porCampo, v.generales); // A5
    if (b.campos.length === 0 && !soloNucleo) return setConfirmarNucleo(true); // A3
    setConfirmarNucleo(false);
    setDesactualizado(null);
    setEnviando(true);
    try {
      const r = await api.publicarVersionPi(escuela, {
        version_base: base,
        titulo: b.titulo.trim(),
        campos: b.campos.map(aCampoPi),
        declaracion_privacidad: declaracion,
        solo_nucleo: soloNucleo,
      });
      onPublicado(r.version);
    } catch (err) {
      if (alExpirar(err)) return; // A7: a CU-02
      if (err instanceof ApiError && err.problema.type === PROBLEMA_VERSION_PI_DESACTUALIZADA) {
        setDesactualizado(err.problema.detail ?? 'Otro Encargado publicó una versión mientras editabas.'); // A7
      } else if (err instanceof ApiError && err.status === 422) {
        // A4 / A5: marca cada campo señalado por el servidor, conservando el resto.
        const errs: Record<string, string[]> = {};
        const gens: string[] = [];
        for (const x of err.problema.errores ?? []) {
          const c = typeof x.campo === 'number' ? b.campos[x.campo] : undefined;
          if (c) (errs[c.uid] ??= []).push(x.mensaje);
          else gens.push(x.mensaje);
        }
        if (err.problema.type === PROBLEMA_CAMPO_PI_PROHIBIDO && Object.keys(errs).length === 0) gens.push(err.problema.detail ?? '');
        if (Object.keys(errs).length === 0 && gens.length === 0) gens.push(err.problema.detail ?? 'Revisá el cuestionario.');
        setPorCampo(errs);
        setGenerales(gens);
        enfocarPrimerError(errs, gens);
      } else {
        setGenerales([err instanceof ApiError ? (err.problema.detail ?? 'No pudimos publicar el cuestionario.') : 'No pudimos conectar. Intentá nuevamente; tu borrador sigue acá.']);
        requestAnimationFrame(() => document.getElementById('pi-errores')?.focus());
      }
    } finally {
      setEnviando(false);
    }
  }

  async function refrescar(): Promise<void> {
    const vigente = await onDesactualizado();
    setBase(vigente);
    setDesactualizado(null);
  }

  return (
    <form noValidate className="tarjeta" aria-labelledby="t-editor" onSubmit={(e) => void publicar(e)}>
      <h2 id="t-editor" style={{ fontSize: '1.2rem', marginTop: 0 }}>
        Campos personalizados del Proyecto Institucional
      </h2>
      <p ref={refEstado} role="status" className="visually-hidden" />

      {desactualizado ? (
        <Alerta tipo="aviso">
          {desactualizado}{' '}
          <Boton variante="fantasma" onClick={() => void refrescar()}>
            Refrescar versión vigente
          </Boton>
        </Alerta>
      ) : null}
      {generales.length > 0 ? (
        <div id="pi-errores" tabIndex={-1}>
          <Alerta tipo="error">
            {generales.length === 1 ? (
              generales[0]
            ) : (
              <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
                {generales.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            )}
          </Alerta>
        </div>
      ) : null}

      <Campo
        id="pi-titulo"
        name="titulo"
        etiqueta="Título de la plantilla *"
        maxLength={160}
        autoComplete="off"
        value={b.titulo}
        onChange={(e) => setB((x) => ({ ...x, titulo: e.target.value }))}
      />

      {b.campos.length > LIMITE_SUGERIDO ? (
        <Alerta tipo="aviso">Tenés {b.campos.length} campos propios. Te sugerimos no superar {LIMITE_SUGERIDO} para no fatigar a los docentes al cargar cada sesión.</Alerta>
      ) : null}

      {b.campos.length === 0 ? <p className="campo__ayuda">Sin campos propios: los docentes completarán solo el núcleo fijo.</p> : null}
      <ol className="lista-campos-pi">
        {b.campos.map((c, i) => {
          const errs = porCampo[c.uid] ?? [];
          const idErr = `pi-err-${c.uid}`;
          return (
            <li key={c.uid}>
              <fieldset id={`pi-campo-${c.uid}`} tabIndex={-1} className={errs.length ? 'campo-pi campo-pi--error' : 'campo-pi'} aria-describedby={errs.length ? idErr : undefined}>
                <legend>Campo {i + 1}</legend>
                {errs.length ? (
                  <ul className="campo__error" id={idErr} style={{ margin: '0 0 0.5rem', paddingLeft: '1.2rem' }}>
                    {errs.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                ) : null}
                <Campo
                  id={`pi-etiqueta-${c.uid}`}
                  etiqueta="Pregunta para el docente *"
                  maxLength={200}
                  autoComplete="off"
                  placeholder="Ej.: ¿Cómo fue el trabajo en equipo del grupo?…"
                  value={c.etiqueta}
                  onChange={(e) => cambiar(c.uid, { etiqueta: e.target.value, ...(c.claveManual ? {} : { clave: claveDesde(e.target.value) }) })}
                />
                <div className="fila-campo-pi">
                  <Campo
                    id={`pi-clave-${c.uid}`}
                    etiqueta="Clave interna"
                    ayuda="Se genera sola. Mantenela igual entre versiones para comparar en el dashboard."
                    maxLength={60}
                    autoComplete="off"
                    spellCheck={false}
                    translate="no"
                    value={c.clave}
                    onChange={(e) => cambiar(c.uid, { clave: e.target.value, claveManual: true })}
                  />
                  <Selector id={`pi-tipo-${c.uid}`} etiqueta="Tipo de dato" value={c.tipo} onChange={(e) => cambiar(c.uid, { tipo: e.target.value as TipoCampoPi })}>
                    {TIPOS.map((t) => (
                      <option key={t.valor} value={t.valor}>
                        {t.etiqueta}
                      </option>
                    ))}
                  </Selector>
                </div>
                {esSeleccion(c.tipo) ? (
                  <div className="campo">
                    <label className="campo__label" htmlFor={`pi-opciones-${c.uid}`}>
                      Opciones (una por línea, al menos 2) *
                    </label>
                    <textarea
                      id={`pi-opciones-${c.uid}`}
                      className="campo__input"
                      rows={4}
                      autoComplete="off"
                      value={c.opcionesTexto}
                      onChange={(e) => cambiar(c.uid, { opcionesTexto: e.target.value })}
                    />
                  </div>
                ) : null}
                <Interruptor id={`pi-oblig-${c.uid}`} etiqueta="Obligatorio" marcado={c.obligatorio} onCambiar={(v) => cambiar(c.uid, { obligatorio: v })} />
                <div className="acciones-campo-pi">
                  <Boton id={`pi-subir-${c.uid}`} variante="fantasma" disabled={i === 0} onClick={() => mover(i, -1)} aria-label={`Subir el campo ${i + 1}`}>
                    Subir
                  </Boton>
                  <Boton id={`pi-bajar-${c.uid}`} variante="fantasma" disabled={i === b.campos.length - 1} onClick={() => mover(i, 1)} aria-label={`Bajar el campo ${i + 1}`}>
                    Bajar
                  </Boton>
                  <Boton variante="peligro" onClick={() => quitar(i)} aria-label={`Quitar el campo ${i + 1}`}>
                    Quitar
                  </Boton>
                </div>
              </fieldset>
            </li>
          );
        })}
      </ol>
      <p>
        <Boton id="pi-agregar" variante="fantasma" onClick={agregar}>
          Agregar campo
        </Boton>{' '}
        <Boton variante="fantasma" aria-pressed={previa} onClick={() => setPrevia((x) => !x)}>
          Vista Previa Docente
        </Boton>
      </p>
      {previa ? <VistaPreviaDocente titulo={b.titulo} campos={b.campos.map(aCampoPi)} /> : null}

      <div className="grupo-opciones__opcion" style={{ margin: '1rem 0' }}>
        <input type="checkbox" id="pi-declaracion" name="declaracion_privacidad" checked={declaracion} onChange={(e) => setDeclaracion(e.target.checked)} />
        <label htmlFor="pi-declaracion">Confirmo que ningún campo solicita identidad ni diagnósticos médicos de alumnos</label>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
        <Boton variante="primario" type="submit" cargando={enviando}>
          Publicar Nueva Versión
        </Boton>
        <Boton variante="fantasma" onClick={onCancelar}>
          Descartar borrador
        </Boton>
      </div>

      {/* A3: solo el núcleo fijo. */}
      <Dialogo
        abierto={confirmarNucleo}
        onCerrar={() => setConfirmarNucleo(false)}
        titulo="¿Publicar solo con el núcleo fijo?"
        acciones={
          <>
            <Boton variante="fantasma" onClick={() => setConfirmarNucleo(false)}>
              Volver al editor
            </Boton>
            <Boton variante="primario" cargando={enviando} onClick={() => void publicar(undefined, true)}>
              Publicar solo el núcleo
            </Boton>
          </>
        }
      >
        <p>Los docentes completarán únicamente el núcleo estándar de cada sesión (fecha, juego, curso, alumnos, duración y satisfacción), sin preguntas propias de la escuela.</p>
      </Dialogo>
    </form>
  );
}
