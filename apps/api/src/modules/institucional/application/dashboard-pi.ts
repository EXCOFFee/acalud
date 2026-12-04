import { consolidarIndicadores } from '../domain/indicadores-pi';
import { DashboardSoloEncargado, PlantelNoVisible, RangoFechasInvertido, SesionInexistente, VersionPiNoEncontrada } from '../domain/errores';
import type {
  FilaSesionDashboard,
  FiltroDashboard,
  GraficosDashboard,
  IndicadorPi,
  KpisDashboard,
  OpcionesDashboard,
  OrdenTabla,
} from '../domain/ports/dashboard-pi.repository';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type { DetalleMiSesion } from '../domain/ports/sesiones-aulicas.repository';
import type { EstadoSuscripcion } from '../domain/ports/suscripcion.repository';
import { cicloLectivo } from '../domain/periodo-escolar';
import { autorizarEncargado } from './plantel';

/** CU-28 paso 2 / A1 (CU-29 A1 usa su propio mensaje). */
const autorizarDashboard = (repos: ReposInstitucional, institucionId: string, usuarioId: string, sinPermiso: () => Error = () => new DashboardSoloEncargado()) =>
  autorizarEncargado(repos, institucionId, usuarioId, sinPermiso);

const hoyAr = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
/** A5 (RN-20.2): el panel sigue disponible, con aviso de período finalizado. */
const FINALIZADAS: EstadoSuscripcion[] = ['closed', 'cancelled'];

export interface PedidoDashboard {
  institucionId: string;
  usuarioId: string;
  suscripcionId: string | null;
  desde: string | null;
  hasta: string | null;
  nivelId: string | null;
  productoId: string | null;
  docenteMiembroId: string | null;
  plantillaId: string | null;
  orden: OrdenTabla;
  ascendente: boolean;
  pagina: number;
  limite: number;
}

export interface VistaDashboard {
  /** Filtros efectivamente aplicados (los hereda CU-29, RN-28.2). null: la escuela no tiene suscripciones (A2). */
  filtro: FiltroDashboard | null;
  periodoFinalizado: boolean;
  opciones: OpcionesDashboard;
  kpis: KpisDashboard;
  graficos: GraficosDashboard;
  indicadores: IndicadorPi[];
  sesiones: FilaSesionDashboard[];
  totalPaginas: number;
}

const KPIS_EN_CERO: KpisDashboard = { sesiones: 0, alumnos: 0, minutos: 0, satisfaccionPromedio: null, docentes: 0, prestamos: 0, ejemplares: 0 };

/**
 * CU-28 pasos 2–6 · El motor: autoriza, resuelve suscripción y rango por defecto y calcula todo.
 * Exportado para CU-29 (RN-28.2 / RN-29.1: mismo cálculo, mismas cifras). Corre dentro de la
 * transacción del llamador.
 */
export async function calcularDashboard(repos: ReposInstitucional, p: PedidoDashboard, sinPermiso?: () => Error): Promise<VistaDashboard> {
  if (p.desde !== null && p.hasta !== null && p.desde > p.hasta) throw new RangoFechasInvertido(); // A3
  await autorizarDashboard(repos, p.institucionId, p.usuarioId, sinPermiso);
  const d = repos.dashboardPi;
  const suscripciones = await d.suscripciones(p.institucionId);
  if (suscripciones.length === 0) {
    // A2: sin suscripción no hay flota ni sesiones; KPIs en cero.
    return {
      filtro: null,
      periodoFinalizado: false,
      opciones: { suscripciones: [], niveles: [], juegos: [], docentes: [], plantillas: [] },
      kpis: KPIS_EN_CERO,
      graficos: { evolucion: [], juegos: [], habilidades: [], flota: { condicion: { intact: 0, incomplete: 0, damaged: 0, retired: 0 }, prestamosAbiertos: 0, prestamosDevueltos: 0 } },
      indicadores: [],
      sesiones: [],
      totalPaginas: 1,
    };
  }
  // Paso 2: la suscripción pedida (de esta escuela, RN-28.1) o la activa o la más reciente.
  const elegida = p.suscripcionId !== null ? suscripciones.find((s) => s.id === p.suscripcionId) : (suscripciones.find((s) => s.estado === 'active') ?? suscripciones[0]);
  if (elegida === undefined) throw new PlantelNoVisible();
  const opciones = await d.opciones(p.institucionId, elegida.id);
  if (p.plantillaId !== null && !opciones.plantillas.some((t) => t.id === p.plantillaId)) throw new VersionPiNoEncontrada();
  // Paso 3: ciclo lectivo en curso por defecto (decisión del usuario, 2026-12-04).
  const ciclo = cicloLectivo(hoyAr());
  const filtro: FiltroDashboard = {
    suscripcionId: elegida.id,
    desde: p.desde ?? ciclo.desde,
    hasta: p.hasta ?? ciclo.hasta,
    nivelId: p.nivelId,
    productoId: p.productoId,
    docenteMiembroId: p.docenteMiembroId,
    plantillaId: p.plantillaId,
  };
  if (filtro.desde > filtro.hasta) throw new RangoFechasInvertido();
  const kpis = await d.kpis(filtro);
  const crudo = await d.respuestasPi(filtro);
  return {
    filtro,
    periodoFinalizado: FINALIZADAS.includes(elegida.estado),
    opciones: { suscripciones, ...opciones },
    kpis,
    graficos: await d.graficos(filtro),
    indicadores: consolidarIndicadores(crudo.campos, crudo.respuestas, filtro.plantillaId !== null),
    sesiones: await d.sesiones(filtro, p.orden, p.ascendente, p.pagina, p.limite),
    totalPaginas: Math.max(1, Math.ceil(kpis.sesiones / p.limite)),
  };
}

/**
 * CU-28 pasos 1–7 (A1–A5) · Motor del Dashboard del PI. Solo lectura. CU-29 reutiliza este mismo
 * cálculo para exportar (RN-28.2 / RNF-07).
 */
export class VerDashboardPi {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(p: PedidoDashboard): Promise<VistaDashboard> {
    return this.uow.transaccion((repos) => calcularDashboard(repos, p));
  }
}

/** CU-28 sección 5 · Respuestas completas de una sesión de la escuela (cualquier docente). Solo lectura. */
export class VerSesionDashboard {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string; sesionId: string }): Promise<DetalleMiSesion> {
    return this.uow.transaccion(async (repos) => {
      await autorizarDashboard(repos, input.institucionId, input.usuarioId);
      const s = await repos.sesionesAulicas.detalle(input.sesionId);
      // RN-28.1: una sesión de otra escuela no existe para este Encargado.
      if (s === null || s.institucionId !== input.institucionId) throw new SesionInexistente();
      return s;
    });
  }
}
