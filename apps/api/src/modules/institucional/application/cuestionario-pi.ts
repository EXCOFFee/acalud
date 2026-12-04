import {
  etiquetaProhibida,
  PLANTILLAS_PI_SUGERIDAS,
  type PlantillaPiEntrada,
  type PlantillaSugeridaPi,
  resumenCambiosPi,
  validarPlantillaPi,
} from '../domain/cuestionario-pi';
import { CampoPiProhibido, PlantillaPiInvalida, SoloEncargadoParametrizaPi, VersionPiDesactualizada, VersionPiNoEncontrada } from '../domain/errores';
import type { CampoPi, VersionPi } from '../domain/ports/cuestionario-pi.repository';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import { autorizarEncargado } from './plantel';

/** CU-25 paso 2 / A1: Encargado activo de una institución activa. */
const autorizarPi = (repos: ReposInstitucional, institucionId: string, usuarioId: string) =>
  autorizarEncargado(repos, institucionId, usuarioId, () => new SoloEncargadoParametrizaPi());

export interface VistaCuestionarioPi {
  /** null: la escuela todavía no tiene ninguna versión (primera configuración, v1). */
  activa: (VersionPi & { campos: CampoPi[] }) | null;
  /** A6: todas las versiones (la activa incluida), la más nueva primero. */
  versiones: VersionPi[];
  /**
   * A2: plantillas sugeridas, mientras la escuela siga con la base automática (decisión del
   * usuario, 2026-12-04): sin versión, o con la v1 sin campos propios.
   */
  sugeridas: readonly PlantillaSugeridaPi[];
}

/** CU-25 pasos 1–4 (A1, A2) · Editor: plantilla vigente con sus campos, historial y sugeridas. */
export class VerCuestionarioPi {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<VistaCuestionarioPi> {
    return this.uow.transaccion(async (repos) => {
      await autorizarPi(repos, input.institucionId, input.usuarioId);
      const versiones = await repos.cuestionarioPi.versiones(input.institucionId);
      const v = versiones.find((x) => x.activa) ?? null;
      const activa = v === null ? null : { ...v, campos: await repos.cuestionarioPi.campos(v.id) };
      const esBase = activa === null || (activa.version === 1 && activa.cantidadCampos === 0);
      return { activa, versiones, sugeridas: esBase ? PLANTILLAS_PI_SUGERIDAS : [] };
    });
  }
}

/** CU-25 A6 · Estructura exacta de una versión (solo lectura) con sus sesiones registradas. */
export class VerVersionPi {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string; plantillaId: string }): Promise<VersionPi & { campos: CampoPi[] }> {
    return this.uow.transaccion(async (repos) => {
      await autorizarPi(repos, input.institucionId, input.usuarioId);
      const v = (await repos.cuestionarioPi.versiones(input.institucionId)).find((x) => x.id === input.plantillaId);
      if (v === undefined) throw new VersionPiNoEncontrada(); // de otra escuela o inexistente
      return { ...v, campos: await repos.cuestionarioPi.campos(v.id) };
    });
  }
}

/** CU-25 pasos 8–11 (A3, A4, A5, A7) · "Publicar Nueva Versión". */
export class PublicarVersionPi {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(
    input: PlantillaPiEntrada & { institucionId: string; usuarioId: string; /** A7: versión vigente sobre la que se editó (null = ninguna). */ versionBase: number | null },
  ): Promise<{ plantillaId: string; version: number }> {
    // Paso 8 / A5: estructura completa antes de tocar la base.
    const p = validarPlantillaPi(input);
    if (p.errores.length > 0) throw new PlantillaPiInvalida(p.errores);
    // Paso 9 / A4 (RN-02): términos de datos personales o clínicos de alumnos.
    const prohibidos = p.campos.flatMap((c, i) => (etiquetaProhibida(c.etiqueta) ? [i] : []));
    if (etiquetaProhibida(p.titulo) || prohibidos.length > 0) throw new CampoPiProhibido(prohibidos);

    return this.uow.transaccion(async (repos) => {
      const { miembroCaller } = await autorizarPi(repos, input.institucionId, input.usuarioId);
      // Paso 10 (RNF-03): con la escuela bloqueada; A7 si otro Encargado publicó mientras tanto.
      const vigente = await repos.cuestionarioPi.bloquearYVersionActiva(input.institucionId);
      if ((vigente?.version ?? null) !== input.versionBase) throw new VersionPiDesactualizada(vigente?.version ?? 0);
      const anteriores = vigente === null ? [] : await repos.cuestionarioPi.campos(vigente.id);
      const nueva = await repos.cuestionarioPi.publicar({ institucionId: input.institucionId, miembroId: miembroCaller.id, titulo: p.titulo, campos: p.campos });
      // RNF-06: autor, número de versión y resumen de cambios.
      await repos.auditoria.registrar({
        tipo: 'pi_form_template_published',
        modulo: 'b2b',
        sujetoTipo: 'pi_form_templates',
        sujetoId: nueva.id,
        actorId: input.usuarioId,
        datos: { version: nueva.version, titulo: p.titulo, campos: p.campos.length, solo_nucleo: p.campos.length === 0, ...resumenCambiosPi(anteriores, p.campos) },
      });
      return { plantillaId: nueva.id, version: nueva.version };
    });
  }
}
