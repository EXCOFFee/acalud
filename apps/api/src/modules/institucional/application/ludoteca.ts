import { MembresiaNoActiva, PlantelNoVisible } from '../domain/errores';
import type { Miembro } from '../domain/ports/plantel.repository';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type {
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
