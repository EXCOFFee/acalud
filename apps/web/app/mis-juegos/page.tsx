'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Boton,
  EstadoCarga,
  EstadoError,
  EstadoVacio,
  IconoDado,
  Tabla,
  type ColumnaTabla,
} from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { fechaCorta } from '@/lib/pedidos';
import { api, ApiError, type MiJuegoAsignado } from '@/lib/api';

export default function MisJuegosPage() {
  const router = useRouter();
  const [juegos, setJuegos] = useState<MiJuegoAsignado[] | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');

  function cargar(): void {
    setEstado('cargando');
    api
      .misJuegosAsignados()
      .then((r) => {
        setJuegos(r.juegos);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/mis-juegos');
        else setEstado('error');
      });
  }

  useEffect(cargar, [router]);

  const columnas: ColumnaTabla<MiJuegoAsignado>[] = [
    { clave: 'nombre', encabezado: 'Juego', render: (j) => j.nombre_producto },
    { clave: 'cantidad', encabezado: 'Cantidad asignada', alinear: 'derecha', render: (j) => j.cantidad },
    { clave: 'sesiones', encabezado: 'Sesiones cargadas', alinear: 'derecha', render: (j) => j.total_sesiones },
    {
      clave: 'ultima',
      encabezado: 'Última sesión',
      render: (j) => (j.ultima_sesion_en ? fechaCorta(j.ultima_sesion_en) : '—'),
    },
    {
      clave: 'acciones',
      encabezado: '',
      render: (j) => (
        <span style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
          <Boton
            variante="fantasma"
            href={`/mis-sesiones?producto_id=${j.producto_id}`}
          >
            Ver historial
          </Boton>
          {/* CU-26 v2: la sesión se carga sobre un préstamo físico de la ludoteca. */}
          <Boton variante="primario" href="/institucion/ludoteca/sesiones/nueva">
            Cargar sesión
          </Boton>
        </span>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Mis juegos</p>
        <h1 style={{ fontSize: 'clamp(1.8rem, 5vw, 2.6rem)', margin: '0.3rem 0 1.2rem' }}>Juegos asignados</h1>

        {estado === 'cargando' ? <EstadoCarga>Cargando tus juegos asignados…</EstadoCarga> : null}

        {estado === 'error' ? (
          <EstadoError titulo="No pudimos cargar tus juegos asignados">
            <Boton variante="primario" onClick={cargar}>
              Reintentar
            </Boton>
          </EstadoError>
        ) : null}

        {estado === 'ok' && juegos && juegos.length === 0 ? (
          <EstadoVacio icono={<IconoDado size={40} />} titulo="Aún no tenés juegos asignados por tu institución">
            Contactá a tu encargado institucional para solicitar licencias.
          </EstadoVacio>
        ) : null}

        {estado === 'ok' && juegos && juegos.length > 0 ? (
          <Tabla columnas={columnas} filas={juegos} claveFila={(j) => j.producto_id} />
        ) : null}
      </main>

    </>
  );
}
