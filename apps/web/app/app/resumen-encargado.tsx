'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Dato, EstadoCarga } from '@/components/ui';
import { api, type DashboardPi, type PrestamoAbierto } from '@/lib/api';
import { conEscuela } from '@/lib/escuela-activa';
import {
  contarEjemplares,
  type ConteoEjemplares,
  diasDesde,
  prestamosMasAntiguos,
  solicitudesAbiertas,
  textoAntiguedad,
} from '@/lib/resumen-ludoteca';

/** `undefined` = cargando; `null` = esa parte no se pudo traer (las demás se muestran igual). */
interface Resumen {
  ejemplares: ConteoEjemplares | null;
  prestamos: { total: number; antiguos: PrestamoAbierto[] } | null;
  servicios: number | null;
  kpis: DashboardPi['kpis'] | null;
}

const num = new Intl.NumberFormat('es-AR');
const fecha = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' });

function valor<T>(r: PromiseSettledResult<T>): T | null {
  return r.status === 'fulfilled' ? r.value : null;
}

/**
 * RFM-10 (V101) · Resumen operativo del Encargado en el inicio de la APK. Cuatro pedidos en
 * paralelo a rutas que ya existen; si uno falla, su bloque dice "no disponible" y el resto se ve.
 * Sin gráficos: el dashboard completo del PI es solo web (CU-28).
 */
export function ResumenEncargado({ institucionId }: { institucionId: string }) {
  const [resumen, setResumen] = useState<Resumen | undefined>(undefined);

  useEffect(() => {
    let vivo = true;
    void Promise.allSettled([
      api.catalogoLudoteca(institucionId),
      api.prestamos(institucionId, 'abiertos'),
      api.solicitudesServicio(institucionId),
      api.dashboardPi(institucionId),
    ]).then(([catalogo, prestamos, servicios, dashboard]) => {
      if (!vivo) return;
      const p = valor(prestamos);
      const d = valor(dashboard);
      const c = valor(catalogo);
      const s = valor(servicios);
      setResumen({
        ejemplares: c ? contarEjemplares(c.juegos) : null,
        prestamos: p ? { total: p.prestamos.length, antiguos: prestamosMasAntiguos(p.prestamos, 3) } : null,
        servicios: s ? solicitudesAbiertas(s.solicitudes) : null,
        kpis: d && d.filtro !== null ? d.kpis : null,
      });
    });
    return () => {
      vivo = false;
    };
  }, [institucionId]);

  return (
    <section className="inicio-movil__bloque" aria-labelledby="t-resumen">
      <h2 id="t-resumen">Resumen de la ludoteca</h2>
      {resumen === undefined ? (
        <EstadoCarga>Cargando el resumen…</EstadoCarga>
      ) : (
        <>
          <h3 className="inicio-movil__subtitulo">Ejemplares</h3>
          {resumen.ejemplares ? (
            <div className="kpis-dashboard kpis-movil">
              <Dato etiqueta="Disponibles">{num.format(resumen.ejemplares.disponibles)}</Dato>
              <Dato etiqueta="Prestados">{num.format(resumen.ejemplares.prestados)}</Dato>
              <Dato etiqueta="Fuera de servicio">{num.format(resumen.ejemplares.fuera_de_servicio)}</Dato>
            </div>
          ) : (
            <p className="campo__ayuda">No disponible por el momento.</p>
          )}

          <h3 className="inicio-movil__subtitulo">Préstamos abiertos más antiguos</h3>
          {resumen.prestamos === null ? (
            <p className="campo__ayuda">No disponible por el momento.</p>
          ) : resumen.prestamos.total === 0 ? (
            <p>No hay préstamos abiertos.</p>
          ) : (
            <>
              <ul className="inicio-movil__prestamos">
                {resumen.prestamos.antiguos.map((p) => (
                  <li key={p.id}>
                    <span className="inicio-movil__juego">{p.titulo}</span>
                    <span>
                      <span className="dato-num">{p.codigo}</span>, {p.curso}
                      {p.docente ? `, ${p.docente}` : ''}
                    </span>
                    <span className="campo__ayuda">
                      Desde el {fecha.format(new Date(p.desde))} ({textoAntiguedad(diasDesde(p.desde))})
                    </span>
                  </li>
                ))}
              </ul>
              <Link className="boton boton--fantasma boton--bloque" href={conEscuela('/institucion/ludoteca/prestamos', institucionId)}>
                Ver los {num.format(resumen.prestamos.total)} préstamos abiertos
              </Link>
            </>
          )}

          <h3 className="inicio-movil__subtitulo">Servicio técnico</h3>
          {resumen.servicios === null ? (
            <p className="campo__ayuda">No disponible por el momento.</p>
          ) : (
            <p>
              {resumen.servicios === 0
                ? 'No hay solicitudes abiertas.'
                : resumen.servicios === 1
                  ? '1 solicitud abierta.'
                  : `${num.format(resumen.servicios)} solicitudes abiertas.`}
            </p>
          )}

          {resumen.kpis ? (
            <>
              <h3 className="inicio-movil__subtitulo">Este período</h3>
              <div className="kpis-dashboard kpis-movil">
                <Dato etiqueta="Sesiones áulicas">{num.format(resumen.kpis.sesiones)}</Dato>
                <Dato etiqueta="Préstamos">{num.format(resumen.kpis.prestamos)}</Dato>
                <Dato etiqueta="Docentes">{num.format(resumen.kpis.docentes)}</Dato>
              </div>
              <p className="campo__ayuda">El panel completo con gráficos y reportes está en la versión web.</p>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
