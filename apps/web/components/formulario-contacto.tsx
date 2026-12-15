'use client';

import { type FormEvent, useId, useRef, useState } from 'react';
import { Alerta, Campo, Selector } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

type CampoContacto = 'nombre' | 'correo' | 'motivo' | 'mensaje';
type Errores = Partial<Record<CampoContacto, string>>;

const MOTIVOS = [
  { valor: 'consulta', texto: 'Consulta general' },
  { valor: 'escuela', texto: 'Mi escuela quiere sumarse' },
  { valor: 'editorial', texto: 'Soy de una editorial' },
  { valor: 'pedido', texto: 'Un pedido que hice' },
];
const MAX_MENSAJE = 2000;
const VACIO = { nombre: '', correo: '', motivo: '', mensaje: '' };

/** Las mismas reglas que el servidor (V136), para avisar antes de enviar; el servidor decide igual. */
function validar(d: typeof VACIO): Errores {
  const e: Errores = {};
  const nombre = d.nombre.trim();
  if (nombre.length < 2 || nombre.length > 80) e.nombre = 'Escribí tu nombre (entre 2 y 80 caracteres).';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.correo.trim())) e.correo = 'Escribí un correo válido, por ejemplo nombre@escuela.edu.ar.';
  if (!d.motivo) e.motivo = 'Elegí el motivo de tu mensaje.';
  const mensaje = d.mensaje.trim();
  if (mensaje.length < 10 || mensaje.length > MAX_MENSAJE) e.mensaje = 'Contanos tu consulta (entre 10 y 2000 caracteres).';
  return e;
}

/** V136 · Formulario de contacto de la portada: el mensaje llega por correo a la casilla de Acalud. */
export function FormularioContacto() {
  const uid = useId();
  const formulario = useRef<HTMLFormElement>(null);
  const [datos, setDatos] = useState(VACIO);
  const [trampa, setTrampa] = useState('');
  const [tocados, setTocados] = useState<Partial<Record<CampoContacto, boolean>>>({});
  const [intento, setIntento] = useState(false);
  const [errorServidor, setErrorServidor] = useState<Errores>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState<string | null>(null);

  const locales = validar(datos);
  const error = (c: CampoContacto): string | undefined =>
    errorServidor[c] ?? (intento || tocados[c] ? locales[c] : undefined);

  function cambiar(c: CampoContacto, valor: string): void {
    setDatos((d) => ({ ...d, [c]: valor }));
    setErrorServidor((e) => ({ ...e, [c]: undefined }));
    setEnviado(null);
  }
  const salir = (c: CampoContacto) => () => setTocados((t) => ({ ...t, [c]: true }));

  function enfocarPrimerError(): void {
    requestAnimationFrame(() => formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  }

  async function enviar(ev: FormEvent<HTMLFormElement>): Promise<void> {
    ev.preventDefault();
    setIntento(true);
    setGeneral(null);
    if (Object.keys(locales).length > 0) {
      enfocarPrimerError();
      return;
    }
    setEnviando(true);
    try {
      const r = await api.enviarContacto({ ...datos, sitio_web: trampa });
      setEnviado(r.mensaje);
      setDatos(VACIO);
      setTocados({});
      setIntento(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422 && err.problema.errores?.length) {
        const porCampo: Errores = {};
        for (const e of err.problema.errores) if (typeof e.campo === 'string') porCampo[e.campo as CampoContacto] = e.mensaje;
        setErrorServidor(porCampo);
        enfocarPrimerError();
      } else if (err instanceof ApiError && err.status === 429) {
        setGeneral(err.problema.detail ?? 'Enviaste varios mensajes seguidos. Probá de nuevo en un rato.');
      } else {
        setGeneral('No pudimos enviar el mensaje. Revisá tu conexión y probá de nuevo.');
      }
    } finally {
      setEnviando(false);
    }
  }

  const restantes = MAX_MENSAJE - datos.mensaje.length;

  return (
    <form ref={formulario} className="contacto__formulario" onSubmit={(e) => void enviar(e)} noValidate>
      {/* La región viva existe desde el principio (así el lector la escucha al cambiar) y la alerta va sin rol propio: se anuncia una sola vez (V140). */}
      <div role="status">
        {enviado ? (
          <Alerta tipo="ok" vivo={false}>
            {enviado}
          </Alerta>
        ) : null}
      </div>
      {general ? <Alerta tipo="error">{general}</Alerta> : null}
      <div className="contacto__fila">
        <Campo
          id={`${uid}-nombre`}
          name="nombre"
          etiqueta="Nombre"
          autoComplete="name"
          required
          maxLength={80}
          value={datos.nombre}
          error={error('nombre')}
          onChange={(e) => cambiar('nombre', e.target.value)}
          onBlur={salir('nombre')}
        />
        <Campo
          id={`${uid}-correo`}
          name="correo"
          etiqueta="Correo electrónico"
          type="email"
          autoComplete="email"
          spellCheck={false}
          required
          maxLength={254}
          placeholder="vos@escuela.edu.ar"
          value={datos.correo}
          error={error('correo')}
          onChange={(e) => cambiar('correo', e.target.value)}
          onBlur={salir('correo')}
        />
      </div>
      <Selector
        id={`${uid}-motivo`}
        name="motivo"
        etiqueta="Motivo"
        required
        value={datos.motivo}
        error={error('motivo')}
        onChange={(e) => cambiar('motivo', e.target.value)}
        onBlur={salir('motivo')}
      >
        <option value="">Elegí una opción</option>
        {MOTIVOS.map((m) => (
          <option key={m.valor} value={m.valor}>
            {m.texto}
          </option>
        ))}
      </Selector>
      <div className="campo">
        <label className="campo__label" htmlFor={`${uid}-mensaje`}>
          Mensaje
        </label>
        <textarea
          id={`${uid}-mensaje`}
          name="mensaje"
          className="campo__input"
          rows={5}
          required
          maxLength={MAX_MENSAJE}
          value={datos.mensaje}
          aria-invalid={error('mensaje') ? true : undefined}
          aria-describedby={`${uid}-mensaje-ayuda${error('mensaje') ? ` ${uid}-mensaje-error` : ''}`}
          onChange={(e) => cambiar('mensaje', e.target.value)}
          onBlur={salir('mensaje')}
        />
        <span className="campo__ayuda" id={`${uid}-mensaje-ayuda`}>
          Te quedan {restantes} caracteres.
        </span>
        {error('mensaje') ? (
          <span className="campo__error" id={`${uid}-mensaje-error`}>
            {error('mensaje')}
          </span>
        ) : null}
      </div>
      {/* Trampa anti-bot (como en el alta, V90): fuera de pantalla, sin foco y oculta a lectores de pantalla. */}
      <div className="trampa" aria-hidden="true">
        <label htmlFor={`${uid}-sitio`}>No completar este campo</label>
        <input id={`${uid}-sitio`} name="sitio_web" type="text" tabIndex={-1} autoComplete="off" value={trampa} onChange={(e) => setTrampa(e.target.value)} />
      </div>
      <button className="boton boton--primario" type="submit" disabled={enviando}>
        {enviando ? 'Enviando…' : 'Enviar mensaje'}
      </button>
    </form>
  );
}
