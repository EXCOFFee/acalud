'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, GrupoOpciones, Insignia, Selector, useToast } from '@/components/ui';
import { api, ApiError, type FormularioResena as Formulario, type RespaldoResena } from '@/lib/api';

// Textos literales de CU-15.
const MENSAJE_SESION = 'Iniciá sesión para publicar una reseña verificada de este juego';
const GUIA = 'Contá cómo funcionó la dinámica en el aula, qué habilidades trabajaste y para qué grupos la recomendás';
const RECORDATORIO_RN02 = 'Por normativa educativa y protección de menores, no incluyas nombres propios, DNI ni diagnósticos médicos de alumnos.';
const MIN = 15;
const MAX = 1500;

type Errores = Partial<Record<'calificacion' | 'nivel_id' | 'comentario' | 'respaldo', string>>;

const ESTRELLAS = [1, 2, 3, 4, 5].map((n) => ({ valor: String(n), etiqueta: n === 1 ? '1 estrella' : `${n} estrellas` }));
const claveRespaldo = (r: RespaldoResena): string => (r.tipo === 'b2c_order' ? 'b2c_order' : `b2b_ludoteca:${r.institucion_id}`);
const etiquetaRespaldo = (r: RespaldoResena): string =>
  r.tipo === 'b2c_order' ? `Compra Verificada — Orden #${r.numero_pedido}` : `Uso Verificado en Ludoteca — ${r.institucion}`;

interface Props {
  juegoId: string;
  /** Se llama al publicar o editar, para que la ficha recargue promedio y lista de reseñas. */
  onCambio: () => void;
}

/**
 * CU-15 · Publicar (y editar) la reseña pedagógica verificada, dentro de la ficha del juego (CU-07).
 * La elegibilidad la calcula siempre el servidor: acá solo se muestra lo que responde.
 * Modern Web Guidance (forms): validación al enviar, error por campo enlazado con aria-describedby,
 * el texto escrito no se borra ante un error, foco al primer campo con problema.
 */
export function FormularioResena({ juegoId, onCambio }: Props) {
  const router = useRouter();
  const uid = useId();
  const { notificar } = useToast();
  const [estado, setEstado] = useState<'cargando' | 'sin-sesion' | 'oculto' | 'ok'>('cargando');
  const [form, setForm] = useState<Formulario | null>(null);

  const [abierto, setAbierto] = useState(false);
  const [calificacion, setCalificacion] = useState('');
  const [nivelId, setNivelId] = useState('');
  const [comentario, setComentario] = useState('');
  const [respaldoElegido, setRespaldoElegido] = useState('');
  const [errores, setErrores] = useState<Errores>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const refTitulo = useRef<HTMLButtonElement>(null);

  const volverALaFicha = `/login?volver=${encodeURIComponent(`/catalogo/juego?id=${juegoId}#resenas`)}`;

  const cargar = useCallback(async (): Promise<void> => {
    try {
      const f = await api.verFormularioResena(juegoId);
      setForm(f);
      setEstado('ok');
      // Con un único respaldo no hay nada que elegir.
      setRespaldoElegido(f.respaldos.length === 1 ? claveRespaldo(f.respaldos[0]!) : '');
    } catch (err) {
      // A1: sin sesión se invita a iniciarla. Cualquier otra falla deja la ficha como estaba.
      setEstado(err instanceof ApiError && err.status === 401 ? 'sin-sesion' : 'oculto');
    }
  }, [juegoId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function abrir(): void {
    if (form?.resena) {
      setCalificacion(String(form.resena.calificacion));
      setNivelId(form.resena.nivel_id);
      setComentario(form.resena.comentario);
    } else {
      setCalificacion('');
      setNivelId('');
      setComentario('');
    }
    setErrores({});
    setErrorGeneral(null);
    setAbierto(true);
  }

  function cerrar(): void {
    setAbierto(false);
    setErrores({});
    setErrorGeneral(null);
    refTitulo.current?.focus();
  }

  if (estado === 'cargando' || estado === 'oculto') return null;

  if (estado === 'sin-sesion') {
    return (
      <div className="resena-form resena-form--aviso">
        <p>{MENSAJE_SESION}</p>
        <Boton variante="primario" href={volverALaFicha}>
          Iniciar sesión
        </Boton>
      </div>
    );
  }
  if (form === null) return null;

  // A2 y A4: sin formulario, solo el motivo.
  if (form.estado === 'no_elegible' || form.estado === 'moderada') {
    return (
      <div className="resena-form resena-form--aviso">
        <Alerta tipo="aviso">{form.mensaje}</Alerta>
      </div>
    );
  }

  const editando = form.estado === 'puede_editar';
  const respaldoActual = form.respaldos.find((r) => claveRespaldo(r) === respaldoElegido) ?? null;
  const fuente = editando ? form.resena!.verificacion : respaldoActual?.tipo ?? null;
  // RN-08: el respaldo de una escuela solo admite los niveles habilitados en ludoteca.
  const niveles = form.niveles.filter((n) => fuente !== 'b2b_ludoteca' || n.admitido_en_ludoteca);
  const sobrante = [...comentario].length;

  function validar(): Errores {
    const e: Errores = {};
    if (!['1', '2', '3', '4', '5'].includes(calificacion)) e.calificacion = 'Elegí una calificación de 1 a 5 estrellas.';
    if (nivelId === '') e.nivel_id = 'Elegí el nivel educativo en que aplicaste el juego.';
    if ([...comentario.trim()].length < MIN) e.comentario = `Contá tu experiencia en al menos ${MIN} caracteres.`;
    if (!editando && form!.respaldos.length > 1 && respaldoActual === null) e.respaldo = 'Elegí con qué respaldo querés verificar tu reseña.';
    return e;
  }

  function enfocarPrimerError(e: Errores): void {
    const orden: (keyof Errores)[] = ['respaldo', 'calificacion', 'nivel_id', 'comentario'];
    const primero = orden.find((c) => e[c]);
    if (primero) document.getElementById(`${uid}-${primero}`)?.focus();
  }

  async function enviar(ev: FormEvent<HTMLFormElement>): Promise<void> {
    ev.preventDefault();
    setErrorGeneral(null);
    const e = validar();
    setErrores(e);
    if (Object.keys(e).length > 0) {
      enfocarPrimerError(e); // A5: el texto escrito se conserva
      return;
    }
    setEnviando(true);
    const datos = { calificacion: Number(calificacion), nivel_id: nivelId, comentario: comentario.trim() };
    try {
      if (editando) {
        const r = await api.editarMiResena(juegoId, datos);
        notificar(r.aval_retirado ? `${r.mensaje} Tu reseña perdió el Aval Institucional y el equipo de Acalud la va a revisar.` : r.mensaje, 'ok');
      } else {
        const respaldo =
          respaldoActual === null
            ? undefined
            : respaldoActual.tipo === 'b2c_order'
              ? ({ tipo: 'b2c_order' } as const)
              : ({ tipo: 'b2b_ludoteca', institucion_id: respaldoActual.institucion_id } as const);
        const r = await api.publicarResena(juegoId, { ...datos, ...(respaldo ? { respaldo } : {}) });
        notificar(r.mensaje, 'ok');
      }
      setAbierto(false);
      await cargar();
      onCambio();
    } catch (err) {
      if (!(err instanceof ApiError)) {
        setErrorGeneral('No pudimos guardar tu reseña. Probá de nuevo.'); // A6: falla técnica, se puede reintentar
      } else if (err.status === 401) {
        router.replace(volverALaFicha); // A6: sesión vencida
      } else if (err.status === 422 && err.problema.errores?.length) {
        const nuevos: Errores = {};
        for (const x of err.problema.errores) {
          if (x.campo === 'calificacion' || x.campo === 'nivel_id' || x.campo === 'comentario' || x.campo === 'respaldo') nuevos[x.campo] = x.mensaje;
        }
        setErrores(nuevos);
        enfocarPrimerError(nuevos);
      } else if (err.status === 409 || err.status === 403) {
        // A4 / A6 / A2: el estado cambió en el servidor. Se informa y se recarga el formulario.
        notificar(err.message, 'info');
        setAbierto(false);
        await cargar();
        onCambio();
      } else {
        setErrorGeneral(err.status < 500 ? err.message : 'No pudimos guardar tu reseña. Probá de nuevo.');
      }
    } finally {
      setEnviando(false);
    }
  }

  if (!abierto) {
    return (
      <div className="resena-form resena-form--aviso">
        {editando && form.resena ? (
          <>
            <p>
              Ya publicaste tu reseña de este juego
              {form.resena.estado === 'flagged' ? ' (fue reportada y está en revisión)' : ''}.
            </p>
            <button type="button" ref={refTitulo} className="boton boton--fantasma" onClick={abrir}>
              Editar mi reseña
            </button>
          </>
        ) : (
          <button type="button" ref={refTitulo} className="boton boton--primario" onClick={abrir}>
            Publicar Reseña Pedagógica
          </button>
        )}
      </div>
    );
  }

  return (
    <form className="resena-form" onSubmit={(e) => void enviar(e)} noValidate aria-labelledby={`${uid}-titulo`}>
      <h3 id={`${uid}-titulo`}>{editando ? 'Editar mi reseña' : 'Publicar reseña pedagógica verificada'}</h3>

      <p className="juego__meta">
        {form.juego.nombre}
        {form.juego.editorial ? ` · ${form.juego.editorial}` : ''}
      </p>

      {/* Respaldo de verificación (paso 4). Editar no lo cambia. */}
      {editando ? (
        <p>
          <Insignia variante="neutra">
            {form.resena!.verificacion === 'b2c_order' ? 'Compra Verificada' : `Uso Verificado en Ludoteca — ${form.resena!.institucion ?? ''}`}
          </Insignia>
        </p>
      ) : form.respaldos.length === 1 ? (
        <p>
          <Insignia variante="neutra">{etiquetaRespaldo(form.respaldos[0]!)}</Insignia>
        </p>
      ) : (
        <GrupoOpciones
          id={`${uid}-respaldo`}
          leyenda="¿Con qué respaldo verificás tu reseña?"
          tipo="radio"
          requerido
          opciones={form.respaldos.map((r) => ({ valor: claveRespaldo(r), etiqueta: etiquetaRespaldo(r) }))}
          valores={respaldoElegido ? [respaldoElegido] : []}
          onChange={([v]) => {
            setRespaldoElegido(v ?? '');
            setNivelId('');
          }}
          error={errores.respaldo}
        />
      )}

      <GrupoOpciones
        id={`${uid}-calificacion`}
        leyenda="Calificación pedagógica"
        tipo="radio"
        requerido
        opciones={ESTRELLAS}
        valores={calificacion ? [calificacion] : []}
        onChange={([v]) => setCalificacion(v ?? '')}
        error={errores.calificacion}
      />

      <Selector
        id={`${uid}-nivel_id`}
        etiqueta="Nivel educativo en que lo aplicaste *"
        value={nivelId}
        onChange={(e) => setNivelId(e.target.value)}
        error={errores.nivel_id}
      >
        <option value="">Elegí un nivel</option>
        {niveles.map((n) => (
          <option key={n.id} value={n.id}>
            {n.nombre}
          </option>
        ))}
      </Selector>

      <div className="campo">
        <label className="campo__label" htmlFor={`${uid}-comentario`}>
          Experiencia pedagógica *
        </label>
        <textarea
          id={`${uid}-comentario`}
          className="campo__input"
          rows={5}
          maxLength={MAX}
          value={comentario}
          placeholder={GUIA}
          onChange={(e) => setComentario(e.target.value)}
          aria-invalid={errores.comentario ? true : undefined}
          aria-describedby={`${uid}-comentario-ayuda${errores.comentario ? ` ${uid}-comentario-error` : ''}`}
        />
        <span className="campo__ayuda" id={`${uid}-comentario-ayuda`}>
          {RECORDATORIO_RN02} · {sobrante}/{MAX}
        </span>
        {errores.comentario ? (
          <span className="campo__error" id={`${uid}-comentario-error`}>
            {errores.comentario}
          </span>
        ) : null}
      </div>

      <p className="juego__meta">
        Tu reseña se mostrará firmada como <strong>{form.autor}</strong>
        {(editando ? form.resena!.verificacion === 'b2b_ludoteca' : respaldoActual?.tipo === 'b2b_ludoteca') ? ' y con el nombre de tu institución' : ''}. No te
        pedimos planificaciones: solo tu experiencia.
      </p>

      {editando && form.resena?.aval_institucional ? (
        <Alerta tipo="aviso">Al guardar los cambios, tu reseña pierde el Aval Institucional y el equipo de Acalud la va a revisar.</Alerta>
      ) : null}

      <div role="alert">{errorGeneral ? <Alerta tipo="error">{errorGeneral}</Alerta> : null}</div>

      <div className="resena-form__acciones">
        <Boton variante="primario" type="submit" cargando={enviando}>
          {editando ? 'Guardar cambios' : 'Publicar Reseña'}
        </Boton>
        <Boton variante="fantasma" type="button" onClick={cerrar} disabled={enviando}>
          Cancelar
        </Boton>
      </div>
    </form>
  );
}

