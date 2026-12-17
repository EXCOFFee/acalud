'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, EstadoCarga, EstadoError, EstadoVacio, Insignia, Tabla, type ColumnaTabla } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type SolicitudServicio } from '@/lib/api';
import { fechaHora } from '@/lib/cotizaciones';

const TIPO: Record<string, string> = { maintenance: 'Mantenimiento', replacement: 'Reposición', special_workshop: 'Jornada especial', retrieval: 'Retiro' };
const ESTADO: Record<string, { texto: string; variante: 'ok' | 'marca' | 'off' | 'neutra' }> = {
  open: { texto: 'Abierta', variante: 'marca' },
  scheduled: { texto: 'Agendada', variante: 'marca' },
  in_progress: { texto: 'En curso', variante: 'marca' },
  resolved: { texto: 'Resuelta', variante: 'ok' },
  closed: { texto: 'Cerrada', variante: 'neutra' },
};
const fechaDia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** CU-19 (v2) · Soporte y Servicios de Ludoteca: solicitudes de la escuela (Encargado). */
export default function ServiciosPage() {
  const router = useRouter();
  const [escuela, setEscuela] = useState<string | null>(null);
  const [lista, setLista] = useState<SolicitudServicio[]>([]);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error' | 'bloqueado'>('cargando');
  const [aviso, setAviso] = useState<string | null>(null);
  const [creada, setCreada] = useState<string | null>(null);

  const alExpirar = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login?volver=/institucion/ludoteca/servicios');
        return true;
      }
      return false;
    },
    [router],
  );

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    setCreada(qs.get('creada'));
    api
      .misMembresias()
      .then(async (r) => {
        const propia = r.escuelas.find((e) => e.id === qs.get('institucion') && e.rol === 'encargado') ?? r.escuelas.find((e) => e.rol === 'encargado');
        if (!propia) {
          setAviso('Solo el Encargado de Ludoteca puede abrir solicitudes de servicio.');
          setEstado('bloqueado');
          return;
        }
        setEscuela(propia.id);
        setLista((await api.solicitudesServicio(propia.id)).solicitudes);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (alExpirar(err)) return;
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setAviso(err.problema.detail ?? 'Solo el Encargado de Ludoteca puede abrir solicitudes de servicio.');
          setEstado('bloqueado');
        } else setEstado('error');
      });
  }, [alExpirar]);

  const nueva = escuela ? `/institucion/ludoteca/servicios/nueva?institucion=${escuela}` : '/institucion/ludoteca/servicios/nueva';
  const columnas: ColumnaTabla<SolicitudServicio>[] = [
    { clave: 'numero', encabezado: 'N.º', render: (t) => `#${t.numero}`, alinear: 'derecha' },
    {
      clave: 'tipo',
      encabezado: 'Tipo',
      render: (t) => (
        <>
          {TIPO[t.tipo] ?? t.tipo}
          {t.fuera_de_cupo ? <span className="campo__ayuda"> · fuera de cupo</span> : null}
        </>
      ),
    },
    { clave: 'ejemplar', encabezado: 'Ejemplar', ajustar: true, render: (t) => (t.ejemplar ? <>{t.ejemplar.titulo} · <span translate="no">{t.ejemplar.codigo}</span></> : '—') },
    { clave: 'estado', encabezado: 'Estado', render: (t) => <Insignia variante={ESTADO[t.estado]?.variante ?? 'neutra'}>{ESTADO[t.estado]?.texto ?? t.estado}</Insignia> },
    { clave: 'fecha', encabezado: 'Fecha', render: (t) => (t.fecha ? fechaDia(t.fecha) : '—') },
    { clave: 'creada', encabezado: 'Pedida', ajustar: true, render: (t) => fechaHora(t.creada) },
    {
      clave: 'detalle',
      encabezado: 'Detalle', ajustar: true,
      render: (t) => (
        <>
          {t.descripcion}
          {t.notas_resolucion ? (
            <>
              <br />
              <span className="campo__ayuda">Acalud: {t.notas_resolucion}</span>
            </>
          ) : null}
        </>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '1.6rem' }}>
        <p className="eyebrow">Módulo Ludotecas</p>
        <h1 style={{ fontSize: 'clamp(1.6rem, 5vw, 2.3rem)', margin: '0.3rem 0 1rem' }}>Soporte y Servicios de Ludoteca</h1>
        <p>
          <Link href="/institucion/ludoteca">Volver al catálogo</Link>
        </p>

        {creada ? <Alerta tipo="ok">¡Solicitud #{creada} registrada! El equipo de Acalud coordinará la atención a la brevedad</Alerta> : null}
        {estado === 'cargando' ? <EstadoCarga>Cargando…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar las solicitudes" /> : null}
        {estado === 'bloqueado' ? <Alerta tipo="aviso">{aviso}</Alerta> : null}

        {estado === 'ok' ? (
          <>
            <p>
              <Boton variante="primario" href={nueva}>
                Nueva Solicitud
              </Boton>
            </p>
            {lista.length === 0 ? (
              <EstadoVacio titulo="Todavía no hay solicitudes de servicio">Pedí mantenimiento o reposición de un ejemplar, o una jornada lúdica especial del PI.</EstadoVacio>
            ) : (
              <Tabla columnas={columnas} filas={lista} claveFila={(t) => t.id} titulo="Solicitudes de servicio" />
            )}
          </>
        ) : null}
      </main>
    </>
  );
}
