import { ExportarSoloEncargado, FalloGeneracionReporte, ReportePiSinDatos, VolumenExportacionExcedido } from '../domain/errores';
import type { UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import { MAX_SESIONES_EXPORTABLES, nombreArchivoReporte } from '../domain/reporte-pi';
import { calcularDashboard, type PedidoDashboard, type VistaDashboard } from './dashboard-pi';
import { generarExcelReportePi } from './generar-excel-reporte-pi';
import { generarPdfReportePi } from './generar-pdf-reporte-pi';
import type { DatosReportePi } from './reporte-pi-datos';

export type FormatoReporte = 'pdf' | 'xlsx';

const fechaDia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const ESTADO: Record<string, string> = { active: 'activa', past_due: 'en mora', cancellation_requested: 'en baja', retrieving: 'en retiro', closed: 'cerrada', cancelled: 'cancelada', pending_payment: 'pendiente de pago' };

/** Paso 2 / paso 6: los filtros aplicados en texto legible, para el documento. */
function filtrosLegibles(v: VistaDashboard): { campo: string; valor: string }[] {
  const f = v.filtro!;
  const o = v.opciones;
  const sus = o.suscripciones.find((s) => s.id === f.suscripcionId)!;
  const plantilla = o.plantillas.find((t) => t.id === f.plantillaId);
  return [
    { campo: 'Período', valor: `${fechaDia(f.desde)} al ${fechaDia(f.hasta)}` },
    { campo: 'Suscripción', valor: `desde ${sus.creada.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })} (${ESTADO[sus.estado] ?? sus.estado})` },
    { campo: 'Nivel educativo', valor: o.niveles.find((n) => n.id === f.nivelId)?.nombre ?? 'Todos' },
    { campo: 'Juego', valor: o.juegos.find((j) => j.id === f.productoId)?.titulo ?? 'Todos' },
    { campo: 'Docente', valor: o.docentes.find((d) => d.id === f.docenteMiembroId)?.nombre ?? 'Todos' },
    { campo: 'Versión del cuestionario', valor: plantilla ? `v${plantilla.version} — ${plantilla.titulo}` : 'Todas (consolidadas por clave)' },
  ];
}

/**
 * CU-29 pasos 5–8 (A1, A2, A3, A5) · Exporta el Reporte del PI con el MISMO motor de CU-28
 * (RN-29.1): mismos filtros, mismas cifras. Audita pi_report_exported (RNF-06).
 */
export class ExportarReportePi {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(
    p: Omit<PedidoDashboard, 'orden' | 'ascendente' | 'pagina' | 'limite'> & { formato: FormatoReporte; incluirObservaciones: boolean },
  ): Promise<{ buffer: Buffer; contentType: string; nombre: string }> {
    return this.uow.transaccion(async (repos) => {
      const v = await calcularDashboard(repos, { ...p, orden: 'fecha', ascendente: false, pagina: 1, limite: 1 }, () => new ExportarSoloEncargado());
      // A2: nada de documentos vacíos.
      if (v.filtro === null || (v.kpis.sesiones === 0 && v.kpis.prestamos === 0)) throw new ReportePiSinDatos();
      // A3: protección de rendimiento (decisión del usuario: avisar y sugerir acotar).
      if (v.kpis.sesiones > MAX_SESIONES_EXPORTABLES) throw new VolumenExportacionExcedido(v.kpis.sesiones);

      const d = repos.dashboardPi;
      const datos: DatosReportePi = {
        membrete: await d.membrete(p.institucionId),
        emitido: new Date(),
        filtros: filtrosLegibles(v),
        kpis: v.kpis,
        graficos: v.graficos,
        indicadores: v.indicadores,
        sesiones: p.formato === 'xlsx' ? await d.sesionesCompletas(v.filtro) : [],
        respuestas: p.formato === 'xlsx' ? await d.respuestasPorSesion(v.filtro) : [],
        rotacion: p.formato === 'xlsx' ? await d.rotacionPorEjemplar(v.filtro) : [],
        incluirObservaciones: p.incluirObservaciones,
      };
      let buffer: Buffer;
      try {
        buffer = p.formato === 'pdf' ? await generarPdfReportePi(datos) : await generarExcelReportePi(datos);
      } catch (e) {
        // A5: se registra el incidente en el servidor; al usuario, el mensaje del CU.
        console.error('[CU-29] falló la generación del reporte', e);
        throw new FalloGeneracionReporte();
      }
      await repos.auditoria.registrar({
        tipo: 'pi_report_exported',
        modulo: 'b2b',
        sujetoTipo: 'institutions',
        sujetoId: p.institucionId,
        actorId: p.usuarioId,
        datos: {
          formato: p.formato,
          observaciones: p.incluirObservaciones,
          filtros: { ...v.filtro },
          sesiones: v.kpis.sesiones,
        },
      });
      const hoy = datos.emitido.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
      return {
        buffer,
        contentType: p.formato === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        nombre: nombreArchivoReporte(datos.membrete.nombre, hoy, p.formato),
      };
    });
  }
}
