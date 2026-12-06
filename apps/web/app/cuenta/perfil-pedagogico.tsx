'use client';

import { type FormEvent, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, Insignia } from '@/components/ui';
import { Interruptor } from '@/components/ui/switch';
import { api, ApiError, type PerfilPedagogico } from '@/lib/api';
import { useCambiosSinGuardar } from '@/lib/sesion-local';

const MENSAJE_NOMBRE = 'Ingresá tu nombre y apellido (entre 3 y 150 caracteres).';
const ERROR_RED = 'No pudimos guardar tus cambios por un problema de conexión. Tus elecciones siguen acá: intentá nuevamente.';

const mismos = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/** Grupo de opciones tocables: checkboxes nativos con aspecto de chip (teclado y lector de pantalla gratis). */
function GrupoOpciones({
  leyenda,
  opciones,
  elegidas,
  onCambiar,
  buscador,
  error,
  idError,
}: {
  leyenda: string;
  opciones: { id: string; nombre: string }[];
  elegidas: string[];
  onCambiar: (ids: string[]) => void;
  buscador?: boolean;
  error?: string | undefined;
  idError: string;
}) {
  const idBusqueda = useId();
  const [filtro, setFiltro] = useState('');
  const visibles = useMemo(() => {
    const f = filtro.trim().toLocaleLowerCase('es');
    return f === '' ? opciones : opciones.filter((o) => o.nombre.toLocaleLowerCase('es').includes(f) || elegidas.includes(o.id));
  }, [filtro, opciones, elegidas]);

  return (
    <fieldset className="opciones" aria-describedby={error ? idError : undefined} data-error={error ? '' : undefined}>
      <legend className="opciones__leyenda">
        {leyenda} <span className="opciones__cuenta">({elegidas.length} elegidas)</span>
      </legend>
      {buscador ? (
        <div className="opciones__buscador">
          <label className="visually-hidden" htmlFor={idBusqueda}>
            Buscar en {leyenda.toLocaleLowerCase('es')}
          </label>
          <input
            id={idBusqueda}
            type="search"
            className="campo__input"
            placeholder="Buscar…"
            autoComplete="off"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
          />
        </div>
      ) : null}
      {opciones.length === 0 ? (
        <p className="opciones__vacio">Todavía no hay opciones cargadas.</p>
      ) : visibles.length === 0 ? (
        <p className="opciones__vacio" role="status">
          Ninguna opción coincide con la búsqueda.
        </p>
      ) : (
        <div className="opciones__lista">
          {visibles.map((o) => {
            const marcada = elegidas.includes(o.id);
            return (
              <label key={o.id} className="opcion-chip">
                <input
                  type="checkbox"
                  checked={marcada}
                  onChange={() => onCambiar(marcada ? elegidas.filter((x) => x !== o.id) : [...elegidas, o.id])}
                />
                <span>{o.nombre}</span>
              </label>
            );
          })}
        </div>
      )}
      {error ? (
        <p id={idError} className="campo__error" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/**
 * CU-05 (v2) · Perfil pedagógico: nombre, niveles, materias y aviso de ofertas. El correo y las
 * instituciones se muestran en solo lectura (el correo se cambia en CU-06; las escuelas, desde su módulo).
 */
export function PerfilPedagogicoForm({ onCambiarCorreo, onNombre }: { onCambiarCorreo: () => void; onNombre: (nombre: string) => void }) {
  const router = useRouter();
  const [datos, setDatos] = useState<PerfilPedagogico | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'listo' | 'error'>('cargando');
  const [nombre, setNombre] = useState('');
  const [niveles, setNiveles] = useState<string[]>([]);
  const [materias, setMaterias] = useState<string[]>([]);
  const [ofertas, setOfertas] = useState(false);
  const [errores, setErrores] = useState<Partial<Record<'nombre_completo' | 'niveles' | 'materias', string | undefined>>>({});
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);

  function aplicar(p: PerfilPedagogico): void {
    setDatos(p);
    setNombre(p.nombre_completo);
    setNiveles(p.niveles);
    setMaterias(p.materias);
    setOfertas(p.notify_offers);
  }

  useEffect(() => {
    let vivo = true;
    api
      .verPerfilPedagogico()
      .then((p) => {
        if (!vivo) return;
        aplicar(p);
        setEstado('listo');
      })
      .catch((err: unknown) => {
        // A1 · la sesión venció: se vuelve a ingresar y se regresa a esta pantalla.
        if (err instanceof ApiError && err.status === 401) router.replace(`/login?volver=${encodeURIComponent('/cuenta')}`);
        else if (vivo) setEstado('error');
      });
    return () => {
      vivo = false;
    };
  }, [router]);

  const sucio =
    datos !== null &&
    (nombre.trim() !== datos.nombre_completo || !mismos(niveles, datos.niveles) || !mismos(materias, datos.materias) || ofertas !== datos.notify_offers);
  useCambiosSinGuardar(sucio);

  async function guardar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setAviso(null);
    const limpio = nombre.trim().replace(/\s+/g, ' ');
    if (limpio.length < 3 || limpio.length > 150) {
      setErrores({ nombre_completo: MENSAJE_NOMBRE });
      document.getElementById('perfil-nombre')?.focus();
      return;
    }
    setErrores({});
    setGuardando(true);
    try {
      const r = await api.guardarPerfilPedagogico({ nombre_completo: limpio, niveles, materias, notify_offers: ofertas });
      aplicar(r);
      onNombre(r.nombre_completo);
      setAviso({ tipo: 'ok', texto: r.mensaje });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/login?volver=${encodeURIComponent('/cuenta')}`);
        return;
      }
      if (err instanceof ApiError && err.status === 422) {
        const porCampo: typeof errores = {};
        for (const x of err.problema.errores ?? []) {
          if (x.campo === 'nombre_completo' || x.campo === 'niveles' || x.campo === 'materias') porCampo[x.campo] = x.mensaje;
        }
        setErrores(porCampo);
        setAviso({ tipo: 'error', texto: err.problema.detail ?? 'Revisá los datos marcados.' });
        // A4 · una opción que ya no existe: se recargan los catálogos y se conserva el resto de lo cargado.
        if (porCampo.niveles || porCampo.materias) {
          try {
            const fresco = await api.verPerfilPedagogico();
            setDatos((d) => (d === null ? fresco : { ...d, catalogo: fresco.catalogo, instituciones: fresco.instituciones }));
            setNiveles((x) => x.filter((id) => fresco.catalogo.niveles.some((o) => o.id === id)));
            setMaterias((x) => x.filter((id) => fresco.catalogo.materias.some((o) => o.id === id)));
          } catch {
            /* sin red: queda el aviso del servidor */
          }
        } else if (porCampo.nombre_completo) {
          document.getElementById('perfil-nombre')?.focus();
        }
      } else {
        // A6 · error de red o del servidor: no se pierde nada de lo elegido.
        setAviso({ tipo: 'error', texto: ERROR_RED });
      }
    } finally {
      setGuardando(false);
    }
  }

  if (estado === 'cargando') return <p style={{ color: 'var(--tinta-suave)' }}>Cargando tu perfil…</p>;
  if (estado === 'error' || datos === null) {
    return (
      <Alerta tipo="error">
        No pudimos cargar tu perfil. <Link href="/cuenta">Reintentar</Link>.
      </Alerta>
    );
  }

  return (
    <form className="tarjeta perfil" onSubmit={(e) => void guardar(e)} noValidate aria-labelledby="perfil-titulo">
      <h2 id="perfil-titulo" className="perfil__titulo">
        Mi perfil
      </h2>

      <Campo
        id="perfil-nombre"
        name="nombre_completo"
        etiqueta="Nombre y apellido"
        autoComplete="name"
        required
        minLength={3}
        maxLength={150}
        error={errores.nombre_completo}
        value={nombre}
        onChange={(e) => {
          setNombre(e.target.value);
          setErrores((x) => ({ ...x, nombre_completo: undefined }));
        }}
      />

      <div className="dato">
        <span className="dato__k">Correo electrónico</span>
        <span className="dato__v perfil__correo">
          {datos.email}
          <Insignia variante={datos.email_verificado ? 'ok' : 'neutra'}>{datos.email_verificado ? 'Verificado' : 'Pendiente de verificar'}</Insignia>
          <Boton variante="fantasma" type="button" onClick={onCambiarCorreo}>
            Cambiar correo
          </Boton>
        </span>
      </div>

      <GrupoOpciones
        leyenda="Niveles que enseño"
        opciones={datos.catalogo.niveles}
        elegidas={niveles}
        onCambiar={(ids) => {
          setNiveles(ids);
          setErrores((x) => ({ ...x, niveles: undefined }));
        }}
        error={errores.niveles}
        idError="perfil-niveles-error"
      />
      <GrupoOpciones
        leyenda="Materias que enseño"
        opciones={datos.catalogo.materias}
        elegidas={materias}
        onCambiar={(ids) => {
          setMaterias(ids);
          setErrores((x) => ({ ...x, materias: undefined }));
        }}
        buscador
        error={errores.materias}
        idError="perfil-materias-error"
      />

      <Interruptor id="perfil-ofertas" etiqueta={`Quiero recibir ofertas y novedades por correo: ${ofertas ? 'Sí' : 'No'}`} marcado={ofertas} onCambiar={setOfertas} />

      <section aria-labelledby="perfil-instituciones" className="perfil__instituciones">
        <h3 id="perfil-instituciones">Mis instituciones</h3>
        {datos.instituciones.length === 0 ? (
          <p className="opciones__vacio">
            Todavía no pertenecés a ninguna institución. <Link href="/institucion">Conocé el programa para escuelas</Link>.
          </p>
        ) : (
          <ul className="perfil__lista">
            {datos.instituciones.map((i) => (
              <li key={i.id}>
                <Link href={i.estado === 'invited' ? '/invitaciones' : `/institucion/ludoteca?institucion=${encodeURIComponent(i.id)}`}>{i.nombre}</Link>{' '}
                <Insignia variante="neutra">{i.rol === 'encargado' ? 'Encargado' : 'Docente'}</Insignia>{' '}
                <Insignia variante={i.estado === 'active' ? 'ok' : 'neutra'}>{i.estado === 'active' ? 'Activo' : 'Invitación pendiente'}</Insignia>
              </li>
            ))}
          </ul>
        )}
      </section>

      {aviso ? <Alerta tipo={aviso.tipo}>{aviso.texto}</Alerta> : null}
      <button className="boton boton--primario" type="submit" disabled={guardando}>
        {guardando ? 'Guardando…' : 'Guardar cambios'}
      </button>
    </form>
  );
}
