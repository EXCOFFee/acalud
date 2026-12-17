'use client';

import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Alerta, Boton, Campo, Dialogo, GrupoOpciones, Insignia, Selector, Tabla, Tabs, type ColumnaTabla } from '@/components/ui';
import { api, ApiError, type CondicionDevolucion, type PrestamoAbierto, PROBLEMA_PRESTAMO_YA_DEVUELTO } from '@/lib/api';
import { hayConexion, SIN_CONEXION_PRESTAMOS, useConexion } from '@/lib/conexion';
import { fechaHora } from '@/lib/cotizaciones';

const CONDICIONES: { valor: CondicionDevolucion; etiqueta: string }[] = [
  { valor: 'intact', etiqueta: 'Íntegro: caja y componentes completos y en buen estado' },
  { valor: 'incomplete', etiqueta: 'Incompleto: falta alguna pieza o carta menor, pero sigue siendo utilizable o reparable' },
  { valor: 'damaged', etiqueta: 'Dañado: deterioro severo que impide su uso en el aula y requiere reposición' },
];

const INSIGNIA: Record<CondicionDevolucion, { etiqueta: string; variante: 'ok' | 'marca' | 'off' }> = {
  intact: { etiqueta: 'Íntegro', variante: 'ok' },
  incomplete: { etiqueta: 'Incompleto', variante: 'marca' },
  damaged: { etiqueta: 'Dañado', variante: 'off' },
};

const MSG_OBSERVACIONES = 'Detallá qué piezas faltan o qué daño presenta el ejemplar para el seguimiento patrimonial.';

/** Días completos desde el retiro (CU-24 paso 3). */
function diasDesde(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

interface Props {
  escuela: string;
  abiertos: PrestamoAbierto[];
  cerrados: PrestamoAbierto[];
  /** Ejemplar con el que se llegó desde la ficha (CU-22): abre directo su devolución. */
  ejemplarADevolver: string | null;
  recargar: () => Promise<void>;
  alExpirar: (err: unknown) => boolean;
  /** `servicio`: CU-24 A2, enlace a CU-19 con el ejemplar y las observaciones precargados. */
  onExito: (mensaje: string, servicio?: string) => void;
}

/** CU-24 (v2) · Préstamos activos, historial de devoluciones y registro de la devolución física. */
export function GestionPrestamos({ escuela, abiertos, cerrados, ejemplarADevolver, recargar, alExpirar, onExito }: Props) {
  // Paso 3 / A6: filtros rápidos por docente, juego o código, y por carga de sesiones.
  const [fDocente, setFDocente] = useState('');
  const [fTexto, setFTexto] = useState('');
  const [fSesiones, setFSesiones] = useState<'' | 'con' | 'sin'>('');

  const [elegido, setElegido] = useState<PrestamoAbierto | null>(null);
  const [condicion, setCondicion] = useState<CondicionDevolucion | ''>('');
  const [notas, setNotas] = useState('');
  const [recordar, setRecordar] = useState(false);
  const [errorCondicion, setErrorCondicion] = useState<string | undefined>();
  const [errorNotas, setErrorNotas] = useState<string | undefined>();
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const enLinea = useConexion(); // RNFM-03
  const refNotas = useRef<HTMLTextAreaElement>(null);
  const abrioDesdeFicha = useRef(false);

  function abrir(p: PrestamoAbierto): void {
    setElegido(p);
    setCondicion('');
    setNotas('');
    setRecordar(false);
    setErrorCondicion(undefined);
    setErrorNotas(undefined);
    setErrorEnvio(null);
  }

  // Paso 1 (variante): "Registrar Devolución" desde un ejemplar de la ficha (CU-22).
  useEffect(() => {
    if (abrioDesdeFicha.current || !ejemplarADevolver) return;
    const p = abiertos.find((x) => x.ejemplar_id === ejemplarADevolver);
    if (p) {
      abrioDesdeFicha.current = true;
      abrir(p);
    }
  }, [abiertos, ejemplarADevolver]);

  const docentes = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of [...abiertos, ...cerrados]) m.set(p.docente_miembro_id, p.docente ?? 'Docente');
    return [...m].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [abiertos, cerrados]);

  const filtrar = (lista: PrestamoAbierto[]): PrestamoAbierto[] => {
    const q = fTexto.trim().toLowerCase();
    return lista.filter(
      (p) =>
        (!fDocente || p.docente_miembro_id === fDocente) &&
        (!q || p.titulo.toLowerCase().includes(q) || p.codigo.toLowerCase().includes(q)) &&
        (fSesiones === '' || (fSesiones === 'con' ? p.sesiones > 0 : p.sesiones === 0)),
    );
  };
  const abiertosF = filtrar(abiertos);
  const cerradosF = filtrar(cerrados);

  async function confirmar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!elegido) return;
    // Paso 7: validación en pantalla.
    if (!condicion) {
      setErrorCondicion('Elegí el estado de conservación al reingreso.');
      document.getElementById('dev_condicion')?.focus();
      return;
    }
    setErrorCondicion(undefined);
    if (condicion !== 'intact' && notas.trim().length < 10) {
      setErrorNotas(MSG_OBSERVACIONES); // A4
      refNotas.current?.focus();
      return;
    }
    setErrorNotas(undefined);
    // RNFM-03 (V103): sin red no se registra; el estado y las notas quedan cargados.
    if (!(await hayConexion())) {
      setErrorEnvio(SIN_CONEXION_PRESTAMOS);
      return;
    }
    setErrorEnvio(null);
    setEnviando(true);
    try {
      const r = await api.registrarDevolucion(escuela, elegido.id, {
        condicion,
        notas: notas.trim() === '' ? null : notas.trim(),
        recordar_sesion: elegido.sesiones === 0 && recordar,
      });
      setElegido(null);
      // Paso 11 / A2: textos del CU y, si volvió incompleto o dañado, el acceso a CU-19.
      onExito(
        r.condicion === 'intact'
          ? `Devolución registrada. ${r.titulo} (${r.codigo}) ya se encuentra disponible nuevamente en la ludoteca.`
          : r.condicion === 'damaged'
            ? 'Devolución registrada. El ejemplar quedó bloqueado automáticamente para nuevos préstamos por daño.'
            : 'Devolución registrada con advertencia de piezas faltantes.',
        // A2: botón destacado a CU-19 con physical_copy_id y la descripción (return_notes) precargados.
        r.condicion === 'intact'
          ? undefined
          : `/institucion/ludoteca/servicios/nueva?institucion=${escuela}&ejemplar=${r.ejemplar_id}&descripcion=${encodeURIComponent(r.notas ?? '')}`,
      );
      await recargar();
    } catch (err) {
      if (alExpirar(err)) return; // A7: a CU-02
      if (err instanceof ApiError && err.problema.type === PROBLEMA_PRESTAMO_YA_DEVUELTO) {
        // A3: rechaza el doble envío y refresca la grilla.
        setElegido(null);
        setAviso(err.problema.detail ?? 'Este préstamo ya fue registrado como devuelto.');
        await recargar();
      } else if (err instanceof ApiError && err.status === 422) {
        setErrorNotas(err.problema.detail ?? MSG_OBSERVACIONES);
        refNotas.current?.focus();
      } else {
        // A7: sin perder las observaciones ingresadas.
        setErrorEnvio(err instanceof ApiError ? (err.problema.detail ?? 'No pudimos registrar la devolución.') : 'No pudimos conectar. Intentá nuevamente.');
      }
    } finally {
      setEnviando(false);
    }
  }

  const columnasActivos: ColumnaTabla<PrestamoAbierto>[] = [
    { clave: 'juego', encabezado: 'Juego', ajustar: true, render: (p) => p.titulo },
    { clave: 'codigo', encabezado: 'Código', render: (p) => <span translate="no">{p.codigo}</span> },
    { clave: 'docente', encabezado: 'Docente', ajustar: true, render: (p) => p.docente ?? '—' },
    { clave: 'curso', encabezado: 'Curso', render: (p) => p.curso },
    {
      clave: 'desde',
      encabezado: 'Retiro',
      ajustar: true,
      render: (p) => {
        const d = diasDesde(p.desde);
        return (
          <>
            {fechaHora(p.desde)}
            <br />
            <span className="campo__ayuda">{d === 0 ? 'hoy' : d === 1 ? 'hace 1 día' : `hace ${d} días`}</span>
          </>
        );
      },
    },
    { clave: 'sesiones', encabezado: 'Sesiones PI', render: (p) => (p.sesiones === 0 ? <Insignia variante="neutra">Sin cargar</Insignia> : `${p.sesiones}`) },
    {
      clave: 'accion',
      encabezado: 'Acción',
      render: (p) => (
        <Boton variante="fantasma" onClick={() => abrir(p)} aria-label={`Registrar devolución de ${p.titulo} (${p.codigo})`}>
          Registrar Devolución
        </Boton>
      ),
    },
  ];

  const columnasHistorial: ColumnaTabla<PrestamoAbierto>[] = [
    { clave: 'juego', encabezado: 'Juego', ajustar: true, render: (p) => p.titulo },
    { clave: 'codigo', encabezado: 'Código', render: (p) => <span translate="no">{p.codigo}</span> },
    { clave: 'docente', encabezado: 'Docente', ajustar: true, render: (p) => p.docente ?? '—' },
    { clave: 'curso', encabezado: 'Curso', render: (p) => p.curso },
    { clave: 'desde', encabezado: 'Retiro', ajustar: true, render: (p) => fechaHora(p.desde) },
    { clave: 'devuelto', encabezado: 'Devuelto', ajustar: true, render: (p) => (p.devuelto_en ? fechaHora(p.devuelto_en) : '—') },
    {
      clave: 'estado',
      encabezado: 'Estado',
      render: (p) => (p.condicion_devolucion ? <Insignia variante={INSIGNIA[p.condicion_devolucion].variante}>{INSIGNIA[p.condicion_devolucion].etiqueta}</Insignia> : '—'),
    },
    { clave: 'sesiones', encabezado: 'Sesiones PI', render: (p) => `${p.sesiones}` },
    { clave: 'notas', encabezado: 'Observaciones', ajustar: true, render: (p) => p.notas_devolucion ?? '—' },
  ];

  const sinResultados = <p>Ningún préstamo coincide con los filtros.</p>;

  return (
    <section aria-labelledby="t-gestion" style={{ marginTop: '1.6rem' }}>
      <h2 id="t-gestion" style={{ fontSize: '1.2rem' }}>
        Préstamos y devoluciones
      </h2>
      {aviso ? <Alerta tipo="aviso">{aviso}</Alerta> : null}

      <div className="filtros-prestamos" role="search" aria-label="Filtrar préstamos">
        <Campo id="dev_q" etiqueta="Juego o código" type="search" autoComplete="off" spellCheck={false} value={fTexto} onChange={(e) => setFTexto(e.target.value)} />
        <Selector id="dev_docente" etiqueta="Docente" value={fDocente} onChange={(e) => setFDocente(e.target.value)}>
          <option value="">Todos</option>
          {docentes.map(([id, nombre]) => (
            <option key={id} value={id}>
              {nombre}
            </option>
          ))}
        </Selector>
        <Selector id="dev_sesiones" etiqueta="Sesiones del PI" value={fSesiones} onChange={(e) => setFSesiones(e.target.value as '' | 'con' | 'sin')}>
          <option value="">Todas</option>
          <option value="con">Con sesiones cargadas</option>
          <option value="sin">Sin sesiones cargadas</option>
        </Selector>
      </div>

      <Tabs
        etiqueta="Préstamos"
        pestanas={[
          {
            id: 'activos',
            etiqueta: `Préstamos activos (${abiertos.length})`,
            contenido:
              abiertos.length === 0 ? (
                <p>No hay ejemplares prestados actualmente</p> // A5
              ) : abiertosF.length === 0 ? (
                sinResultados
              ) : (
                <Tabla columnas={columnasActivos} filas={abiertosF} claveFila={(p) => p.id} />
              ),
          },
          {
            id: 'historial',
            etiqueta: 'Historial de devoluciones',
            contenido:
              cerrados.length === 0 ? (
                <p>Todavía no hay devoluciones registradas.</p>
              ) : cerradosF.length === 0 ? (
                sinResultados
              ) : (
                <Tabla columnas={columnasHistorial} filas={cerradosF} claveFila={(p) => p.id} />
              ),
          },
        ]}
      />

      {/* Pasos 5–7: recepción y control físico. */}
      <Dialogo
        abierto={elegido !== null}
        onCerrar={() => setElegido(null)}
        titulo="Registrar Devolución"
        acciones={
          <>
            <Boton variante="fantasma" onClick={() => setElegido(null)}>
              Cancelar
            </Boton>
            <Boton variante="primario" type="submit" form="form-devolucion" cargando={enviando}>
              Confirmar Devolución Física
            </Boton>
          </>
        }
      >
        {elegido ? (
          <form id="form-devolucion" noValidate onSubmit={(e) => void confirmar(e)}>
            <p style={{ marginTop: 0, marginBottom: '0.25rem' }}>
              <strong>{elegido.titulo}</strong> (<span translate="no">{elegido.codigo}</span>)
            </p>
            <p style={{ marginTop: 0 }}>
              Prestado a {elegido.docente ?? 'un docente'} para {elegido.curso}, desde el {fechaHora(elegido.desde)}.
            </p>
            {errorEnvio ? <Alerta tipo="error">{errorEnvio}</Alerta> : null}
            {!enLinea && errorEnvio !== SIN_CONEXION_PRESTAMOS ? <Alerta tipo="aviso">{SIN_CONEXION_PRESTAMOS}</Alerta> : null}
            <GrupoOpciones
              id="dev_condicion"
              leyenda="Estado de conservación al reingreso"
              tipo="radio"
              requerido
              opciones={CONDICIONES}
              valores={condicion ? [condicion] : []}
              onChange={(v) => {
                setCondicion((v[0] as CondicionDevolucion | undefined) ?? '');
                setErrorCondicion(undefined);
              }}
              error={errorCondicion}
            />
            <div className="campo">
              <label className="campo__label" htmlFor="dev_notas">
                Observaciones de devolución{condicion && condicion !== 'intact' ? ' *' : ' (opcional)'}
              </label>
              <textarea
                ref={refNotas}
                id="dev_notas"
                name="notas"
                autoComplete="off"
                className="campo__input"
                rows={3}
                maxLength={2000}
                value={notas}
                aria-invalid={errorNotas ? true : undefined}
                aria-describedby={errorNotas ? 'dev_notas-error' : 'dev_notas-ayuda'}
                onChange={(e) => {
                  setNotas(e.target.value);
                  if (errorNotas && e.target.value.trim().length >= 10) setErrorNotas(undefined);
                }}
              />
              {errorNotas ? (
                <span className="campo__error" id="dev_notas-error">
                  {errorNotas}
                </span>
              ) : (
                <span className="campo__ayuda" id="dev_notas-ayuda">
                  Obligatorias (al menos 10 caracteres) si el juego volvió incompleto o dañado.
                </span>
              )}
            </div>
            {elegido.sesiones === 0 ? (
              // RN-24.2: informa sin bloquear la devolución.
              <>
                <Alerta tipo="aviso">Este préstamo no tiene sesiones del Proyecto Institucional cargadas.</Alerta>
                <div className="grupo-opciones__opcion">
                  <input type="checkbox" id="dev_recordar" name="recordar_sesion" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} />
                  <label htmlFor="dev_recordar">Enviar recordatorio al docente para cargar la sesión del PI</label>
                </div>
              </>
            ) : (
              <p className="campo__ayuda">Sesiones del PI cargadas: {elegido.sesiones}</p>
            )}
          </form>
        ) : null}
      </Dialogo>
    </section>
  );
}
