'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Alerta, Boton, Dialogo, EstadoCarga, Insignia } from '@/components/ui';
import { api, ApiError, type FichaResenaAdmin } from '@/lib/api';
import { fechaHora } from '@/lib/cotizaciones';
import { ESTADOS_RESENA, ETIQUETA_REVISION_MENORES, FUENTES, HITOS_RESENA, MENSAJE_MOTIVO_CORTO, MOTIVO_MAX, MOTIVO_MIN } from './estados';

type Modal = 'publicar' | 'ocultar' | 'aval' | null;

/** CU-35 pasos 5–10, A3–A6 · Ficha de moderación con las acciones habilitadas por el servidor. */
export function FichaResena({ id, atajos, onCerrar, onCambio }: { id: string; atajos: string[]; onCerrar: () => void; onCambio: () => void }) {
  const [f, setF] = useState<FichaResenaAdmin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [texto, setTexto] = useState('');
  const [errTexto, setErrTexto] = useState<string | null>(null);

  const cargar = useCallback(async (): Promise<void> => {
    try {
      setF(await api.verResenaAdmin(id));
    } catch {
      setError('No pudimos abrir la reseña.');
    }
  }, [id]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const abrir = (m: Exclude<Modal, null>): void => {
    setTexto('');
    setErrTexto(null);
    setError(null);
    setExito(null);
    setModal(m);
  };

  /** Rechazo del servidor (otro admin moderó antes, A5, falla): se informa y se refresca. */
  async function fallo(err: unknown, porDefecto: string): Promise<void> {
    setModal(null);
    if (err instanceof ApiError && err.status === 401) {
      window.location.assign('/login?volver=/admin/resenas');
      return;
    }
    setError(err instanceof ApiError ? (err.problema.detail ?? porDefecto) : 'No pudimos conectar. No se modificó nada: podés reintentar.');
    await cargar();
    onCambio();
  }

  async function exitoso(mensaje: string): Promise<void> {
    setModal(null);
    setExito(mensaje);
    await cargar();
    onCambio();
  }

  async function publicar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!f) return;
    setEnviando(true);
    try {
      const r = await api.publicarResenaAdmin(id, texto.trim() || undefined);
      await exitoso(f.estado === 'flagged' ? `Reseña #${r.numero} aprobada. Sigue publicada en el catálogo.` : `Reseña #${r.numero} restituida. Vuelve a ser visible en el catálogo público.`);
    } catch (err) {
      await fallo(err, 'No pudimos publicar la reseña.');
    } finally {
      setEnviando(false);
    }
  }

  async function ocultar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const t = texto.trim();
    const v = t.length < MOTIVO_MIN ? MENSAJE_MOTIVO_CORTO : t.length > MOTIVO_MAX ? `El motivo admite hasta ${MOTIVO_MAX} caracteres.` : null; // A6
    setErrTexto(v);
    if (v) {
      document.getElementById('ocu_motivo')?.focus();
      return;
    }
    setEnviando(true);
    try {
      const r = await api.ocultarResenaAdmin(id, t);
      // Paso 10, texto del CU.
      await exitoso(`Reseña #${r.numero} ocultada correctamente. Ya no es visible en el catálogo público ni incide en la calificación del juego.`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422 && err.problema.errores?.[0]) setErrTexto(err.problema.errores[0].mensaje);
      else await fallo(err, 'No pudimos ocultar la reseña.');
    } finally {
      setEnviando(false);
    }
  }

  async function cambiarAval(): Promise<void> {
    if (!f) return;
    setEnviando(true);
    try {
      const r = await api.cambiarAvalResenaAdmin(id, !f.aval);
      await exitoso(r.aval ? `Aval Institucional otorgado a la reseña #${r.numero}.` : `Aval Institucional revocado de la reseña #${r.numero}.`);
    } catch (err) {
      await fallo(err, 'No pudimos actualizar el aval.');
    } finally {
      setEnviando(false);
    }
  }

  const puede = (a: FichaResenaAdmin['acciones'][number]) => f?.acciones.includes(a) ?? false;
  const restituir = puede('restituir');

  return (
    <Dialogo abierto onCerrar={onCerrar} titulo={f ? `Reseña #${f.numero}` : 'Reseña'} ancho="ancho">
      {f === null && !error ? <EstadoCarga>Cargando…</EstadoCarga> : null}
      {error ? <Alerta tipo="error">{error}</Alerta> : null}
      {exito ? <Alerta tipo="ok">{exito}</Alerta> : null}
      {f ? (
        <>
          <dl className="datos-lista" style={{ marginBottom: '1rem' }}>
            <dt>Estado</dt>
            <dd style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
              <Insignia variante={ESTADOS_RESENA[f.estado].variante}>{ESTADOS_RESENA[f.estado].etiqueta}</Insignia>
              {f.revision_pendiente ? <Insignia variante="marca">{ETIQUETA_REVISION_MENORES}</Insignia> : null}
              {f.aval ? <Insignia variante="marca">Aval Institucional</Insignia> : null}
            </dd>
            <dt>Juego</dt>
            <dd>
              {f.juego}
              {f.editorial ? ` · ${f.editorial}` : ''}
            </dd>
            <dt>Calificación</dt>
            <dd>{f.calificacion} de 5</dd>
            <dt>Nivel aplicado</dt>
            <dd>{f.nivel}</dd>
            <dt>Autor</dt>
            <dd>
              {f.autor.nombre} · {f.autor.email}
            </dd>
            {/* RN-06: respaldo de la verificación original. */}
            <dt>Verificación</dt>
            <dd>
              {FUENTES[f.fuente]}
              {f.orden ? (
                <>
                  {' '}
                  · Orden <span translate="no">{f.orden.numero}</span> ({f.orden.estado})
                </>
              ) : null}
              {f.institucion ? ` · ${f.institucion.nombre}${f.institucion.estado_suscripcion ? ` (suscripción: ${f.institucion.estado_suscripcion})` : ''}` : null}
            </dd>
            <dt>Fecha</dt>
            <dd>
              {fechaHora(f.creada)}
              {f.editada !== f.creada ? ` · última edición ${fechaHora(f.editada)}` : ''}
            </dd>
          </dl>

          <section aria-labelledby="t-comentario" className="tarjeta" style={{ marginBottom: '1rem' }}>
            <h3 id="t-comentario" style={{ fontSize: '1.05rem', marginTop: 0 }}>
              Comentario
            </h3>
            <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{f.comentario}</p>
          </section>

          <div className="dialogo__acciones" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
            {puede('aprobar') || restituir ? (
              <Boton variante="primario" onClick={() => abrir('publicar')}>
                {restituir ? 'Restituir y Publicar' : 'Aprobar / Mantener Publicada'}
              </Boton>
            ) : null}
            {puede('otorgar_aval') || puede('revocar_aval') ? (
              <Boton variante="fantasma" onClick={() => abrir('aval')}>
                {puede('otorgar_aval') ? 'Otorgar Aval Institucional' : 'Revocar Aval Institucional'}
              </Boton>
            ) : null}
            {puede('ocultar') ? (
              <Boton variante="peligro" onClick={() => abrir('ocultar')}>
                {f.revision_pendiente ? 'Confirmar ocultamiento' : 'Ocultar Reseña'}
              </Boton>
            ) : null}
          </div>

          <section aria-labelledby="t-historial" style={{ marginTop: '1.2rem' }}>
            <h3 id="t-historial" style={{ fontSize: '1.05rem' }}>
              Historial de moderación
            </h3>
            {f.historial.length === 0 ? (
              <p className="campo__ayuda">Sin moderaciones registradas.</p>
            ) : (
              <ol style={{ paddingLeft: '1.2rem', margin: 0 }}>
                {f.historial.map((h, i) => (
                  <li key={`${h.accion}-${i}`} style={{ marginBottom: '0.3rem' }}>
                    <strong>
                      {HITOS_RESENA[h.accion] ?? h.accion}
                      {h.accion === 'review_institutional_badge_updated' ? (h.datos['aval'] === true ? ': otorgado' : ': revocado') : ''}
                    </strong>{' '}
                    · {fechaHora(h.fecha)}
                    {h.actor ? ` · ${h.actor}` : ''}
                    {typeof h.datos['motivo'] === 'string' ? <span className="campo__ayuda" style={{ display: 'block' }}>Motivo: {h.datos['motivo']}</span> : null}
                    {typeof h.datos['nota'] === 'string' ? <span className="campo__ayuda" style={{ display: 'block' }}>Nota: {h.datos['nota']}</span> : null}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      ) : null}

      {/* A3: aprobar o restituir con nota opcional. */}
      <Dialogo abierto={modal === 'publicar'} onCerrar={() => setModal(null)} titulo={restituir ? 'Restituir la reseña' : 'Aprobar la reseña'}>
        <form noValidate onSubmit={(e) => void publicar(e)}>
          <p>{restituir ? 'La reseña vuelve a ser visible en el catálogo público y a contar en la calificación del juego.' : 'Verificaste que el comentario cumple las normas comunitarias y de privacidad. La reseña sigue publicada.'}</p>
          <div className="campo">
            <label className="campo__label" htmlFor="pub_nota">
              Nota para auditoría (opcional)
            </label>
            <textarea id="pub_nota" className="campo__input" rows={2} maxLength={MOTIVO_MAX} value={texto} onChange={(e) => setTexto(e.target.value)} />
          </div>
          <div className="dialogo__acciones">
            <Boton variante="fantasma" type="button" onClick={() => setModal(null)}>
              Volver
            </Boton>
            <Boton variante="primario" type="submit" cargando={enviando}>
              {restituir ? 'Restituir' : 'Aprobar / Publicar'}
            </Boton>
          </div>
        </form>
      </Dialogo>

      {/* Pasos 6–8 / A6: ocultar con motivo obligatorio; los atajos completan el texto (V28). */}
      <Dialogo abierto={modal === 'ocultar'} onCerrar={() => setModal(null)} titulo={f?.revision_pendiente ? 'Confirmar el ocultamiento' : 'Ocultar la reseña'}>
        <form noValidate onSubmit={(e) => void ocultar(e)}>
          {f?.revision_pendiente ? (
            <p>La reseña ya está oculta porque alguien reportó datos de menores. Al confirmar queda registrado tu motivo y le avisamos al autor. Si el reporte no corresponde, cerrá este diálogo y usá Restituir.</p>
          ) : null}
          <p>Deja de verse en el catálogo público y de contar en la calificación del juego{f?.aval ? '; también se revoca su Aval Institucional' : ''}. Le avisamos al autor con el motivo. El texto y el puntaje no se modifican.</p>
          {atajos.length > 0 ? (
            <fieldset style={{ border: 0, padding: 0, margin: '0 0 0.8rem' }}>
              <legend className="campo__label">Motivos frecuentes</legend>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                {atajos.map((a) => (
                  <Boton
                    key={a}
                    variante={texto === a ? 'primario' : 'fantasma'}
                    type="button"
                    aria-pressed={texto === a}
                    onClick={() => {
                      setTexto(a);
                      setErrTexto(null);
                    }}
                  >
                    {a}
                  </Boton>
                ))}
              </div>
            </fieldset>
          ) : null}
          <div className="campo">
            <label className="campo__label" htmlFor="ocu_motivo">
              Motivo *
            </label>
            <textarea
              id="ocu_motivo"
              className="campo__input"
              rows={3}
              maxLength={MOTIVO_MAX}
              value={texto}
              aria-invalid={errTexto ? true : undefined}
              aria-describedby={errTexto ? 'ocu_motivo-ayuda ocu_motivo-error' : 'ocu_motivo-ayuda'}
              onChange={(e) => setTexto(e.target.value)}
            />
            <span className="campo__ayuda" id="ocu_motivo-ayuda">
              Entre {MOTIVO_MIN} y {MOTIVO_MAX} caracteres. Queda en auditoría y se envía al autor.
            </span>
            {errTexto ? (
              <span className="campo__error" id="ocu_motivo-error" role="alert">
                {errTexto}
              </span>
            ) : null}
          </div>
          <div className="dialogo__acciones">
            <Boton variante="fantasma" type="button" onClick={() => setModal(null)}>
              Volver
            </Boton>
            <Boton variante="peligro" type="submit" cargando={enviando}>
              Ocultar Reseña
            </Boton>
          </div>
        </form>
      </Dialogo>

      {/* A4: otorgar o revocar el aval, con confirmación. */}
      <Dialogo
        abierto={modal === 'aval'}
        onCerrar={() => setModal(null)}
        titulo={f?.aval ? 'Revocar el Aval Institucional' : 'Otorgar el Aval Institucional'}
        acciones={
          <>
            <Boton variante="fantasma" autoFocus onClick={() => setModal(null)}>
              Volver
            </Boton>
            <Boton variante="primario" cargando={enviando} onClick={() => void cambiarAval()}>
              Confirmar
            </Boton>
          </>
        }
      >
        <p>
          {f?.aval
            ? 'La reseña deja de mostrarse con el sello de Aval Institucional en la ficha del juego.'
            : `La reseña se destacará en la ficha del juego con el sello de Aval Institucional${f?.institucion ? `, junto al nombre de ${f.institucion.nombre}` : ''}.`}
        </p>
      </Dialogo>
    </Dialogo>
  );
}
