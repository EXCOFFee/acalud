import { EjemplarNoCorresponde, MembresiaNoActiva, PlantelNoVisible } from '../domain/errores';
import type { Miembro } from '../domain/ports/plantel.repository';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type {
  EjemplarEscaneado,
  EjemplarLudoteca,
  FichaLudoteca,
  FiltroCatalogoLudoteca,
  JuegoLudoteca,
  MembresiaEscuela,
  Opcion,
} from '../domain/ports/ludoteca.repository';
import type { EstadoSuscripcion } from '../domain/ports/suscripcion.repository';

/**
 * CU-22 paso 2 / A1 / RN-22.1 · Miembro ACTIVO (docente o encargado) de esa institución. Ajeno →
 * 404 sin revelar la escuela; invitación pendiente o revocado → 403 con el motivo.
 */
export async function autorizarMiembroActivo(repos: ReposInstitucional, institucionId: string, usuarioId: string): Promise<Miembro> {
  if ((await repos.plantel.institucionActiva(institucionId)) === null) throw new PlantelNoVisible();
  const m = await repos.plantel.membresiaDe(institucionId, usuarioId);
  if (m === null) throw new PlantelNoVisible();
  if (m.estado === 'invited' || m.estado === 'revoked') throw new MembresiaNoActiva(m.estado);
  return m;
}

/** A3: solo una suscripción activa admite préstamos nuevos; en mora o en baja, solo consulta. */
const PRESTAMOS_HABILITADOS: EstadoSuscripcion[] = ['active'];
/** Estados con ludoteca visible (activa, en mora o en baja con ejemplares todavía en la escuela). */
const CON_LUDOTECA: EstadoSuscripcion[] = ['active', 'past_due', 'cancellation_requested', 'retrieving'];

export interface VistaCatalogoLudoteca {
  rol: 'encargado' | 'docente';
  /** null: la escuela no tiene una ludoteca en funcionamiento (A2). */
  estadoSuscripcion: EstadoSuscripcion | null;
  prestamosHabilitados: boolean;
  /** A2: activa pero Acalud todavía no despachó los ejemplares. */
  enPreparacion: boolean;
  juegos: JuegoLudoteca[];
  opciones: { niveles: Opcion[]; materias: Opcion[]; habilidades: Opcion[] };
}

/** CU-22 A5: escuelas donde el usuario es miembro activo (selector de establecimiento). */
export class VerMisEscuelas {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}
  async ejecutar(usuarioId: string): Promise<MembresiaEscuela[]> {
    return this.uow.transaccion((repos) => repos.ludoteca.membresiasActivas(usuarioId));
  }
}

/** CU-22 pasos 1–5 (A2, A3, A4) · Catálogo interno de la escuela con la disponibilidad en el momento. Solo lectura. */
export class VerCatalogoLudoteca {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string; filtro: FiltroCatalogoLudoteca }): Promise<VistaCatalogoLudoteca> {
    return this.uow.transaccion(async (repos) => {
      const m = await autorizarMiembroActivo(repos, input.institucionId, input.usuarioId);
      const s = await repos.ludoteca.suscripcion(input.institucionId);
      const vacia = { niveles: [], materias: [], habilidades: [] };
      if (s === null || !CON_LUDOTECA.includes(s.estado)) {
        return { rol: m.rol, estadoSuscripcion: s?.estado ?? null, prestamosHabilitados: false, enPreparacion: false, juegos: [], opciones: vacia };
      }
      const juegos = await repos.ludoteca.catalogo(s.id, input.filtro);
      const opciones = await repos.ludoteca.opcionesDeFiltro(s.id);
      return {
        rol: m.rol,
        estadoSuscripcion: s.estado,
        prestamosHabilitados: PRESTAMOS_HABILITADOS.includes(s.estado),
        enPreparacion: s.estado === 'active' && (await repos.ludoteca.cantidadEjemplares(s.id)) === 0,
        juegos,
        opciones,
      };
    });
  }
}

export interface VistaFichaLudoteca {
  rol: 'encargado' | 'docente';
  prestamosHabilitados: boolean;
  ficha: FichaLudoteca;
  /** RN-22.2: solo para el Encargado. */
  ejemplares: EjemplarLudoteca[] | null;
  /** Docente: ¿tiene un préstamo abierto de este juego? (acceso a CU-26). */
  tienePrestamoActivo: boolean;
}

/** CU-22 pasos 6–7 · Ficha pedagógica + disponibilidad; el Encargado ve además los ejemplares. */
export class VerFichaLudoteca {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string; productoId: string }): Promise<VistaFichaLudoteca> {
    return this.uow.transaccion(async (repos) => {
      const m = await autorizarMiembroActivo(repos, input.institucionId, input.usuarioId);
      const s = await repos.ludoteca.suscripcion(input.institucionId);
      if (s === null || !CON_LUDOTECA.includes(s.estado)) throw new PlantelNoVisible();
      const ficha = await repos.ludoteca.ficha(s.id, input.productoId);
      if (ficha === null) throw new PlantelNoVisible(); // RN-22.1: juegos de otras escuelas o del depósito, no
      const esEncargado = m.rol === 'encargado';
      return {
        rol: m.rol,
        prestamosHabilitados: PRESTAMOS_HABILITADOS.includes(s.estado),
        ficha,
        ejemplares: esEncargado ? await repos.ludoteca.ejemplares(s.id, input.productoId) : null,
        tienePrestamoActivo: await repos.ludoteca.tienePrestamoActivo(s.id, m.id, input.productoId),
      };
    });
  }
}

/** CU-22 A7: acciones que la APK ofrece tras escanear, según rol y estado (V97). */
export type AccionEjemplar = 'ver_ficha' | 'cargar_sesion' | 'prestar' | 'devolver' | 'reportar';

/**
 * Las mismas precondiciones que validan los casos de uso destino, para no ofrecer un botón que
 * después falla: prestar (CU-23: suscripción activa, en la escuela, ni dañado ni retirado),
 * devolver (CU-24: préstamo abierto, en cualquier estado de la suscripción), reportar (CU-19:
 * suscripción activa, en estantería y sin ticket abierto) y cargar sesión (CU-26: el préstamo
 * abierto es de quien escanea). El servidor vuelve a validar todo al ejecutar cada acción.
 */
export function accionesEjemplar(
  rol: 'encargado' | 'docente',
  estadoSuscripcion: EstadoSuscripcion,
  e: Pick<EjemplarEscaneado, 'ubicacion' | 'condicion' | 'prestamo' | 'ticketsAbiertos'>,
  miembroId: string,
): AccionEjemplar[] {
  const acciones: AccionEjemplar[] = ['ver_ficha'];
  if (e.prestamo !== null && e.prestamo.docenteMiembroId === miembroId) acciones.push('cargar_sesion');
  if (rol !== 'encargado') return acciones;
  const activa = PRESTAMOS_HABILITADOS.includes(estadoSuscripcion);
  const enEstanteria = e.ubicacion === 'assigned_to_school';
  if (activa && enEstanteria && !['damaged', 'retired'].includes(e.condicion)) acciones.push('prestar');
  if (e.prestamo !== null) acciones.push('devolver');
  if (activa && enEstanteria && e.ticketsAbiertos.length === 0) acciones.push('reportar');
  return acciones;
}

export interface VistaEjemplarEscaneado {
  rol: 'encargado' | 'docente';
  producto: { id: string; titulo: string };
  /** RN-22.2: el detalle físico (código, estados, docente, tickets) solo para el Encargado. */
  ejemplar: Omit<EjemplarEscaneado, 'productoId' | 'titulo'> | null;
  /** Préstamo abierto de quien escanea (para cargar la sesión, CU-26). */
  miPrestamoId: string | null;
  acciones: AccionEjemplar[];
}

/**
 * CU-22 A7 (V97) · Consulta directa de un ejemplar por su asset_code (escaneo en la APK o ingreso
 * manual). Solo lectura. El código tiene que ser de un ejemplar de la suscripción de ESA escuela:
 * de otra escuela, del depósito o inexistente responden lo mismo (no revela inventario ajeno).
 */
export class ConsultarEjemplarPorCodigo {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string; codigo: string }): Promise<VistaEjemplarEscaneado> {
    return this.uow.transaccion(async (repos) => {
      const m = await autorizarMiembroActivo(repos, input.institucionId, input.usuarioId);
      const s = await repos.ludoteca.suscripcion(input.institucionId);
      if (s === null || !CON_LUDOTECA.includes(s.estado)) throw new EjemplarNoCorresponde();
      const e = await repos.ludoteca.ejemplarPorCodigo(s.id, input.codigo);
      if (e === null) throw new EjemplarNoCorresponde();
      const { productoId, titulo, ...fisico } = e;
      const miPrestamoId = e.prestamo !== null && e.prestamo.docenteMiembroId === m.id ? e.prestamo.id : null;
      return {
        rol: m.rol,
        producto: { id: productoId, titulo },
        ejemplar: m.rol === 'encargado' ? fisico : null,
        miPrestamoId,
        acciones: accionesEjemplar(m.rol, s.estado, e, m.id),
      };
    });
  }
}
