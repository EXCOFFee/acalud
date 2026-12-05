'use client';

import { useState } from 'react';
import { Alerta, Boton, Dialogo, GrupoOpciones } from '@/components/ui';
import { api, ApiError, type DashboardPi } from '@/lib/api';

const fechaDia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const A5 = 'No pudimos generar el archivo en este momento. Intentá nuevamente o probá con el otro formato.';

/**
 * CU-29 (v2, <<extend>> de CU-28) · "Exportar Reporte (PDF / Excel)". Hereda exactamente los
 * filtros que el servidor aplicó en el panel (RN-28.2): `datos.filtro`.
 */
export function ExportarReporte({ escuela, datos, alExpirar }: { escuela: string; datos: DashboardPi; alExpirar: (e: unknown) => boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [formato, setFormato] = useState<'pdf' | 'xlsx'>('pdf');
  const [observaciones, setObservaciones] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);

  const f = datos.filtro;
  // A2: sin datos no se ofrece la exportación (evita documentos vacíos).
  const sinDatos = f === null || (datos.kpis.sesiones === 0 && datos.kpis.prestamos === 0);
  const o = datos.opciones;
  const filtrosLegibles = f
    ? [
        ['Período', `${fechaDia(f.desde)} al ${fechaDia(f.hasta)}`],
        ['Nivel educativo', o.niveles.find((n) => n.id === f.nivel_id)?.nombre ?? 'Todos'],
        ['Juego', o.juegos.find((j) => j.id === f.producto_id)?.titulo ?? 'Todos'],
        ['Docente', o.docentes.find((d) => d.id === f.docente_miembro_id)?.nombre ?? 'Todos'],
        ['Versión del cuestionario', ((t) => (t ? `v${t.version} — ${t.titulo}` : 'Todas (consolidadas)'))(o.plantillas.find((t) => t.id === f.plantilla_id))],
      ]
    : [];

  async function generar(): Promise<void> {
    if (!f || generando) return; // paso 4: sin solicitudes duplicadas
    setGenerando(true);
    setError(null);
    try {
      await api.exportarReportePi(
        escuela,
        {
          suscripcion_id: f.suscripcion_id,
          desde: f.desde,
          hasta: f.hasta,
          nivel_id: f.nivel_id ?? undefined,
          producto_id: f.producto_id ?? undefined,
          docente_miembro_id: f.docente_miembro_id ?? undefined,
          plantilla_id: f.plantilla_id ?? undefined,
        },
        formato,
        observaciones,
      );
      setAbierto(false);
      setExito('Reporte del PI descargado con éxito.'); // paso 8
    } catch (err) {
      if (alExpirar(err)) return; // A5: a CU-02
      // A1 / A2 / A3 traen su texto; cualquier otra falla, el de A5.
      setError(err instanceof ApiError && err.status !== 500 && err.problema.detail ? err.problema.detail : A5);
    } finally {
      setGenerando(false);
    }
  }

  return (
    <>
      <Boton
        variante="primario"
        disabled={sinDatos}
        aria-describedby={sinDatos ? 'exp-sin-datos' : undefined}
        onClick={() => {
          setError(null);
          setExito(null);
          setAbierto(true);
        }}
      >
        Exportar Reporte (PDF / Excel)
      </Boton>
      {sinDatos ? <span id="exp-sin-datos" className="campo__ayuda"> No hay datos para exportar con los filtros actuales.</span> : null}
      {exito ? (
        <div role="status" style={{ marginTop: '0.6rem' }}>
          <Alerta tipo="ok">{exito}</Alerta>
        </div>
      ) : null}

      {/* Paso 2: confirmación con los filtros; A4: cancelar no envía nada. */}
      <Dialogo
        abierto={abierto}
        onCerrar={() => setAbierto(false)}
        titulo="Exportar Reporte del PI"
        acciones={
          <>
            <Boton variante="fantasma" onClick={() => setAbierto(false)}>
              Cancelar
            </Boton>
            <Boton variante="primario" cargando={generando} onClick={() => void generar()}>
              Generar y Descargar
            </Boton>
          </>
        }
      >
        {error ? <Alerta tipo="error">{error}</Alerta> : null}
        <p style={{ marginTop: 0 }}>El documento incluye exactamente lo que ves en el panel con estos filtros:</p>
        <dl className="filtros-exportacion">
          {filtrosLegibles.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <GrupoOpciones
          id="exp-formato"
          leyenda="Formato"
          tipo="radio"
          opciones={[
            { valor: 'pdf', etiqueta: 'PDF — documento formal para actas o Inspección' },
            { valor: 'xlsx', etiqueta: 'Excel (.xlsx) — planilla para análisis propio' },
          ]}
          valores={[formato]}
          onChange={(v) => setFormato(v[0] === 'xlsx' ? 'xlsx' : 'pdf')}
        />
        <div className="grupo-opciones__opcion">
          <input type="checkbox" id="exp-obs" name="observaciones" checked={observaciones} onChange={(e) => setObservaciones(e.target.checked)} />
          <label htmlFor="exp-obs">Incluir el anexo de observaciones de texto libre</label>
        </div>
      </Dialogo>
    </>
  );
}
