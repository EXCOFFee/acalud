'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Alerta,
  Boton,
  EstadoCarga,
  EstadoError,
  EstadoVacio,
  IconoCarrito,
  IconoEscuela,
  IconoGraficoBarras,
  IconoGraficoLinea,
  IconoDocumento,
  IconoPaquete,
  IconoUsuarios,
} from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type MiInstitucion } from '@/lib/api';

/**
 * Hub del BC Institucional. Se va a completar con enlaces reales a inventario, asignaciones,
 * docentes, reportes y dashboard a medida que esas unidades (D2-D7 del plan de frontend) se
 * implementen — por ahora solo confirma la membresía.
 */
export default function InstitucionPage() {
  const router = useRouter();
  const [mia, setMia] = useState<MiInstitucion | null>(null); // null = todavía no se sabe (cargando/error)
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [pendientes, setPendientes] = useState(0);

  useEffect(() => {
    api
      .misInvitaciones()
      .then((r) => setPendientes(r.invitaciones.length))
      .catch(() => setPendientes(0)); // el aviso es secundario: sin él la página sigue funcionando
  }, []);

  useEffect(() => {
    api
      .miInstitucion()
      .then((r) => {
        setMia(r);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/institucion');
        else setEstado('error');
      });
  }, [router]);

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Institución</p>
        <h1 style={{ fontSize: 'clamp(1.8rem, 5vw, 2.6rem)', margin: '0.3rem 0 1.2rem' }}>Tu institución</h1>

        {estado === 'cargando' ? <EstadoCarga>Cargando…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar tu institución" /> : null}

        {/* CU-21 A3: el docente ve sus invitaciones pendientes al entrar. */}
        {pendientes > 0 ? (
          <div style={{ marginBottom: '1rem' }}>
            <Alerta tipo="aviso">
              Tenés {pendientes === 1 ? 'una invitación pendiente' : `${pendientes} invitaciones pendientes`} a una ludoteca
              escolar. <Link href="/invitaciones">Ver invitaciones</Link>
            </Alerta>
          </div>
        ) : null}

        {estado === 'ok' && mia?.institucion_id === null ? (
          <EstadoVacio
            icono={<IconoEscuela size={40} />}
            titulo="Todavía no estás vinculado a ninguna institución"
            accion={
              <Boton variante="primario" href="/institucion/registrar">
                Registrar mi institución
              </Boton>
            }
          >
            Si sos encargado de una institución educativa, registrala para empezar a comprar en
            lote y asignar licencias a tus docentes.
          </EstadoVacio>
        ) : null}

        {estado === 'ok' && mia?.institucion_id !== null ? (
          <div className="tarjeta">
            <p style={{ margin: '0 0 1rem' }}>
              {mia?.es_encargado
                ? 'Sos el encargado principal de tu institución.'
                : 'Formás parte de tu institución.'}
            </p>
            {/* CU-22 (v2): el catálogo de la ludoteca reemplaza al inventario de licencias de v1 (CU-025). */}
            <Link className="boton boton--fantasma" href="/institucion/ludoteca">
              <IconoPaquete size={18} /> Catálogo de Ludoteca
            </Link>
            {mia?.es_encargado ? (
              <Link className="boton boton--fantasma" href="/institucion/carrito" style={{ marginLeft: '0.6rem' }}>
                <IconoCarrito size={18} /> Comprar en lote
              </Link>
            ) : null}
            {mia?.es_encargado ? (
              <Link className="boton boton--fantasma" href="/institucion/cotizaciones/nueva" style={{ marginLeft: '0.6rem' }}>
                <IconoPaquete size={18} /> Solicitar cotización
              </Link>
            ) : null}
            {mia?.es_encargado ? (
              <Link className="boton boton--fantasma" href="/institucion/presupuestos" style={{ marginLeft: '0.6rem' }}>
                <IconoDocumento size={18} /> Presupuestos por aprobar
              </Link>
            ) : null}
            {mia?.es_encargado ? (
              <Link className="boton boton--fantasma" href="/institucion/suscripcion" style={{ marginLeft: '0.6rem' }}>
                <IconoDocumento size={18} /> Suscripción y cotizaciones
              </Link>
            ) : null}
            {mia?.es_encargado ? (
              <Link className="boton boton--fantasma" href="/institucion/plantel" style={{ marginLeft: '0.6rem' }}>
                <IconoUsuarios size={18} /> Plantel docente
              </Link>
            ) : null}
            {mia?.es_encargado ? (
              <Link className="boton boton--fantasma" href="/institucion/docentes" style={{ marginLeft: '0.6rem' }}>
                <IconoUsuarios size={18} /> Ver docentes asignados
              </Link>
            ) : null}
            {mia?.es_encargado ? (
              <Link className="boton boton--fantasma" href="/institucion/reportes" style={{ marginLeft: '0.6rem' }}>
                <IconoGraficoBarras size={18} /> Reporte de uso
              </Link>
            ) : null}
            {mia?.es_encargado ? (
              <Link className="boton boton--fantasma" href="/institucion/dashboard" style={{ marginLeft: '0.6rem' }}>
                <IconoGraficoLinea size={18} /> Dashboard pedagógico
              </Link>
            ) : null}
          </div>
        ) : null}
      </main>
    </>
  );
}
