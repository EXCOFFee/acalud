import {
  CargaSesionesCerrada,
  CuestionarioSesionInvalido,
  PrestamoNoPropio,
  RangoFechasInvertido,
  SesionDeOtroDocente,
  SesionInexistente,
  SesionInvalida,
  SinPrestamosParaSesion,
} from '../domain/errores';
import type { DetalleMiSesion, FiltroMisSesiones, HistorialMisSesiones, PlantillaSesion, PrestamoDelDocente } from '../domain/ports/sesiones-aulicas.repository';
import type { UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type { EstadoSuscripcion } from '../domain/ports/suscripcion.repository';
import { type NucleoSesion, validarSesion, type ValorRespuesta } from '../domain/sesion-aulica';
import { autorizarMiembroActivo } from './ludoteca';

/** A6: con la suscripción cerrada ya no se cargan sesiones (solo lectura en CU-27). */
const CERRADAS: EstadoSuscripcion[] = ['closed', 'cancelled'];

const hoyAr = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

export interface FormularioSesion {
  /** Préstamos propios (paso 3) con `habilitado` = false si su suscripción ya cerró (A6). */
  prestamos: (PrestamoDelDocente & { habilitado: boolean })[];
  plantilla: PlantillaSesion;
}

/** CU-26 pasos 1–4 (A1, A2, A6) · Préstamos del docente y versión vigente del cuestionario. */
export class VerFormularioSesion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<FormularioSesion> {
    return this.uow.transaccion(async (repos) => {
      const m = await autorizarMiembroActivo(repos, input.institucionId, input.usuarioId); // paso 2 / A1 (membresía)
      if (!(await repos.sesionesAulicas.tienePrestamos(m.id))) throw new SinPrestamosParaSesion(); // A1
      const prestamos = await repos.sesionesAulicas.prestamosDelDocente(m.id);
      let plantilla = await repos.sesionesAulicas.plantillaActiva(input.institucionId);
      if (plantilla === null) {
        // A2: para no frenar la carga, plantilla base con el núcleo fijo solamente.
        await repos.sesionesAulicas.crearPlantillaBase(input.institucionId, m.id);
        plantilla = (await repos.sesionesAulicas.plantillaActiva(input.institucionId))!;
      }
      return { prestamos: prestamos.map((p) => ({ ...p, habilitado: !CERRADAS.includes(p.estadoSuscripcion) })), plantilla };
    });
  }
}

export interface SesionRegistrada {
  sesionId: string;
  /** A5: se guardó con una versión que ya no es la vigente. */
  versionActualizada: boolean;
  /** Idempotency-Key repetida: es la misma sesión de antes, no se creó otra. */
  repetida: boolean;
}

/** CU-26 pasos 5–9 (A3, A5, A6, A7) · "Guardar Sesión". */
export class RegistrarSesionAulica {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: {
    institucionId: string;
    usuarioId: string;
    prestamoId: string;
    plantillaId: string;
    nucleo: NucleoSesion;
    respuestas: { campoId: string; valor: ValorRespuesta }[];
    clave: string | null;
  }): Promise<SesionRegistrada> {
    return this.uow.transaccion(async (repos) => {
      const r = repos.sesionesAulicas;
      const m = await autorizarMiembroActivo(repos, input.institucionId, input.usuarioId);
      // Reintento de la misma carga (A7 en 4G): devuelve la sesión ya creada.
      const previa = input.clave === null ? null : await r.porClave(m.id, input.clave);
      if (previa !== null) return { sesionId: previa.id, versionActualizada: false, repetida: true };

      // Paso 7 (RN-26.1): préstamo propio y de esta escuela.
      const p = await r.prestamo(input.prestamoId);
      if (p === null || p.institucionId !== input.institucionId || p.docenteMiembroId !== m.id) throw new PrestamoNoPropio();
      if (CERRADAS.includes(p.estadoSuscripcion)) throw new CargaSesionesCerrada(); // A6
      // Paso 7 / A5: cualquier versión de la escuela; si ya no es la vigente, se guarda igual con ella.
      const t = await r.plantillaDeInstitucion(input.plantillaId, input.institucionId);
      if (t === null) throw new CuestionarioSesionInvalido();

      const v = validarSesion(input.nucleo, t.campos, input.respuestas, hoyAr(), p.retiro);
      if (v.errores.length > 0) throw new SesionInvalida(v.errores); // A3

      const id = await r.registrar({
        suscripcionId: p.suscripcionId,
        prestamoId: p.id,
        productoId: p.productoId,
        miembroId: m.id,
        plantillaId: t.id,
        fecha: input.nucleo.fecha,
        curso: input.nucleo.curso.trim(),
        alumnos: input.nucleo.alumnos,
        duracion: input.nucleo.duracion,
        satisfaccion: input.nucleo.satisfaccion,
        clave: input.clave,
        respuestas: v.respuestas,
      });
      if (id === null) {
        // Otro envío con la misma clave ganó la carrera: misma sesión.
        const ganadora = (await r.porClave(m.id, input.clave!))!;
        return { sesionId: ganadora.id, versionActualizada: false, repetida: true };
      }
      await repos.auditoria.registrar({
        tipo: 'game_session_recorded',
        modulo: 'b2b',
        sujetoTipo: 'game_sessions',
        sujetoId: id,
        actorId: input.usuarioId,
        datos: { prestamo_id: p.id, plantilla_id: t.id, version: t.version, respuestas: v.respuestas.length },
      });
      return { sesionId: id, versionActualizada: !t.activa, repetida: false };
    });
  }
}

export interface VistaMisSesiones extends HistorialMisSesiones {
  /** Paso 3 / A4: "Cargar Nueva Sesión" solo si la suscripción admite nuevas cargas. */
  cargaHabilitada: boolean;
  /** Paso 3: juegos para el selector del filtro. */
  juegos: { id: string; titulo: string }[];
}

/** CU-27 pasos 1–4 (A1–A5) · Historial propio en la escuela activa. Solo lectura. */
export class VerMisSesiones {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string; filtro: FiltroMisSesiones }): Promise<VistaMisSesiones> {
    const f = input.filtro;
    if (f.desde !== null && f.hasta !== null && f.desde > f.hasta) throw new RangoFechasInvertido(); // A3
    return this.uow.transaccion(async (repos) => {
      // RN-27.1: solo la membresía propia en ESTA escuela (A5: sin cruzar establecimientos).
      const m = await autorizarMiembroActivo(repos, input.institucionId, input.usuarioId);
      const historial = await repos.sesionesAulicas.historial(m.id, f);
      const s = await repos.ludoteca.suscripcion(input.institucionId);
      return {
        ...historial,
        juegos: await repos.sesionesAulicas.juegosDeMisSesiones(m.id),
        cargaHabilitada: s !== null && !CERRADAS.includes(s.estado),
      };
    });
  }
}

/** CU-27 pasos 5–7 (A1) · Detalle con la versión exacta del cuestionario (RN-05). Solo lectura. */
export class VerDetalleMiSesion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string; sesionId: string }): Promise<DetalleMiSesion> {
    return this.uow.transaccion(async (repos) => {
      const m = await autorizarMiembroActivo(repos, input.institucionId, input.usuarioId);
      const d = await repos.sesionesAulicas.detalle(input.sesionId);
      if (d === null) throw new SesionInexistente();
      // A1 / RNF-02: sin acceso horizontal a sesiones de otros docentes ni de otras escuelas.
      if (d.institucionId !== input.institucionId || d.docenteMiembroId !== m.id) throw new SesionDeOtroDocente();
      return d;
    });
  }
}
