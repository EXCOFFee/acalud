'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alerta, Boton, EstadoCarga, EstadoError, Insignia, Tabla, type ColumnaTabla } from '@/components/ui';
import { api, type FichaLudotecaVista } from '@/lib/api';
import { fechaHora } from '@/lib/cotizaciones';
import { semaforo } from './semaforo';

type Ejemplar = NonNullable<FichaLudotecaVista['ejemplares']>[number];

export const UBICACION: Record<string, string> = {
  assigned_to_school: 'En estantería',
  on_loan: 'Prestado',
  pending_retrieval: 'Retiro pendiente',
};
export const CONDICION: Record<string, { etiqueta: string; variante: 'ok' | 'marca' | 'off' }> = {
  intact: { etiqueta: 'Intacto', variante: 'ok' },
  incomplete: { etiqueta: 'Incompleto', variante: 'marca' },
  damaged: { etiqueta: 'Dañado', variante: 'off' },
  retired: { etiqueta: 'De baja', variante: 'off' },
};

/** CU-22 pasos 6–7 · Ficha de Ludoteca: pedagógica para todos; ejemplares solo para el Encargado (RN-22.2). */
export function FichaJuegoLudoteca({ institucionId, productoId, onVolver }: { institucionId: string; productoId: string; onVolver: () => void }) {
  const [v, setV] = useState<FichaLudotecaVista | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'no-existe'>('cargando');

  useEffect(() => {
    api
      .fichaLudoteca(institucionId, productoId)
      .then((r) => {
        setV(r);
        setEstado('ok');
      })
      .catch((err: unknown) => setEstado((err as { status?: number }).status === 404 ? 'no-existe' : 'error'));
  }, [institucionId, productoId]);

  const volver = (
    <Boton variante="fantasma" onClick={onVolver}>
      Volver al catálogo
    </Boton>
  );
  if (estado === 'cargando') return <EstadoCarga>Cargando el juego…</EstadoCarga>;
  if (estado === 'error') return <EstadoError titulo="No pudimos cargar el juego" />;
  if (estado === 'no-existe' || v === null) {
    return (
      <>
        <Alerta tipo="aviso">Ese juego no está en la ludoteca de tu escuela.</Alerta>
        {volver}
      </>
    );
  }

  const f = v.ficha;
  const s = semaforo(f);
  const columnas: ColumnaTabla<Ejemplar>[] = [
    { clave: 'codigo', encabezado: 'Código', render: (e) => <span translate="no">{e.codigo}</span> },
    { clave: 'ubicacion', encabezado: 'Ubicación', ajustar: true, render: (e) => UBICACION[e.ubicacion] ?? e.ubicacion },
    { clave: 'condicion', encabezado: 'Estado', render: (e) => <Insignia variante={CONDICION[e.condicion]?.variante ?? 'off'}>{CONDICION[e.condicion]?.etiqueta ?? e.condicion}</Insignia> },
    {
      clave: 'prestamo',
      encabezado: 'Préstamo',
      ajustar: true,
      render: (e) => (e.prestamo ? `${e.prestamo.docente ?? 'Docente'} · ${e.prestamo.curso} · desde ${fechaHora(e.prestamo.desde)}` : '—'),
    },
    { clave: 'tickets', encabezado: 'Tickets abiertos', render: (e) => (e.tickets_abiertos.length ? `${e.tickets_abiertos.length}` : '—') },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (e) =>
        // Acceso directo a CU-23 con el ejemplar preseleccionado (solo en estantería y con préstamos habilitados).
        v.prestamos_habilitados && e.ubicacion === 'assigned_to_school' && !['damaged', 'retired'].includes(e.condicion) ? (
          <Link className="boton boton--fantasma" href={`/institucion/ludoteca/prestamos?institucion=${institucionId}&ejemplar=${e.id}`} aria-label={`Registrar préstamo de ${e.codigo}`}>
            Registrar préstamo
          </Link>
        ) : e.ubicacion === 'on_loan' && v.rol === 'encargado' ? (
          // CU-24 paso 1: devolución desde el ejemplar (habilitada en cualquier estado de la suscripción, RN-24.3).
          <Link className="boton boton--fantasma" href={`/institucion/ludoteca/prestamos?institucion=${institucionId}&devolver=${e.id}`} aria-label={`Registrar devolución de ${e.codigo}`}>
            Registrar devolución
          </Link>
        ) : null,
    },
  ];

  return (
    <article aria-labelledby="t-juego">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 id="t-juego" style={{ fontSize: '1.4rem', margin: 0 }}>
          {f.titulo}
        </h2>
        {volver}
      </div>
      {f.editorial ? <p className="campo__ayuda">{f.editorial}</p> : null}

      {/* Disponibilidad física en el momento. */}
      <p className={s.clase} style={{ fontSize: '1.05rem' }}>
        {s.texto} <span className="campo__ayuda">(de {f.total})</span>
      </p>
      {f.alguno_incompleto ? <Alerta tipo="aviso">Algún ejemplar disponible tiene un faltante menor.</Alerta> : null}

      {v.rol === 'docente' ? (
        <p className="campo__ayuda">
          Para usarlo en el aula, pedile el retiro físico al Encargado de Ludoteca.
          {v.tiene_prestamo_activo ? ' Ya tenés un préstamo de este juego: después de usarlo, cargá la sesión.' : ''}
        </p>
      ) : null}

      <dl className="datos-lista" style={{ margin: '1rem 0' }}>
        {f.resumen_pedagogico ? (
          <>
            <dt>Resumen pedagógico</dt>
            <dd>{f.resumen_pedagogico}</dd>
          </>
        ) : null}
        {f.notas_continuidad ? (
          <>
            <dt>Plan de Continuidad Pedagógica</dt>
            <dd>{f.notas_continuidad}</dd>
          </>
        ) : null}
        {f.descripcion ? (
          <>
            <dt>Descripción</dt>
            <dd>{f.descripcion}</dd>
          </>
        ) : null}
        <dt>Niveles</dt>
        <dd>{f.niveles.join(', ') || '—'}</dd>
        <dt>Materias</dt>
        <dd>{f.materias.join(', ') || '—'}</dd>
        <dt>Habilidades</dt>
        <dd>{f.habilidades.join(', ') || '—'}</dd>
        <dt>Edad · jugadores · duración</dt>
        <dd>
          {[
            f.edad_min ? `${f.edad_min}${f.edad_max ? `–${f.edad_max}` : '+'} años` : null,
            f.jugadores_min ? `${f.jugadores_min}${f.jugadores_max ? `–${f.jugadores_max}` : '+'} jugadores` : null,
            f.duracion_minutos ? `${f.duracion_minutos}\u00a0min` : null,
          ]
            .filter(Boolean)
            .join(' · ') || '—'}
        </dd>
        {f.tutorial_url ? (
          <>
            <dt>Video tutorial</dt>
            <dd>
              <a href={f.tutorial_url} target="_blank" rel="noopener noreferrer">
                Ver el tutorial (se abre en otra pestaña)
              </a>
            </dd>
          </>
        ) : null}
      </dl>

      {v.ejemplares ? (
        <>
          <Tabla titulo="Ejemplares físicos" columnas={columnas} filas={v.ejemplares} claveFila={(e) => e.id} />
          {!v.prestamos_habilitados ? <p className="campo__ayuda">Los préstamos nuevos están suspendidos.</p> : null}
        </>
      ) : null}
    </article>
  );
}
