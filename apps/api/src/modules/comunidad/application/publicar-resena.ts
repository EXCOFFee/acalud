import { DatosResenaInvalidos, JuegoNoDisponible, ResenaDuplicada, ResenaModerada, ResenaNoElegible, ResenaNoEncontrada } from '../domain/errores';
import type { ReposResenaVerificada, ResenasVerificadasRepository, UnidadDeTrabajoResenaVerificada } from '../domain/ports/resenas-verificadas.repository';
import {
  MENSAJE_ACTUALIZADA,
  MENSAJE_DUPLICADA,
  MENSAJE_MODERADA,
  MENSAJE_NO_ELEGIBLE,
  MENSAJE_PUBLICADA,
  type DatosResena,
  type MiResena,
  type NivelAplicable,
  type Respaldo,
  type RespaldoElegido,
  resolverRespaldo,
  validarResena,
} from '../domain/resena-verificada';
import type { JuegoAResenar } from '../domain/ports/resenas-verificadas.repository';
import type { FuenteVerificacion } from '../domain/moderacion-resena';

export type EstadoFormulario = 'puede_publicar' | 'puede_editar' | 'moderada' | 'no_elegible';

export interface FormularioResena {
  estado: EstadoFormulario;
  /** A2 / A4: por qué no hay formulario. */
  mensaje: string | null;
  juego: JuegoAResenar;
  /** RN-15.1: cómo se va a mostrar la autoría. */
  autor: string;
  respaldos: Respaldo[];
  resena: MiResena | null;
  niveles: NivelAplicable[];
}

/** RN-08: el respaldo de una escuela solo admite niveles habilitados en B2B (V63). */
async function exigirNivel(repos: ResenasVerificadasRepository, nivelId: string, fuente: FuenteVerificacion): Promise<void> {
  const nivel = (await repos.niveles()).find((n) => n.id === nivelId);
  if (nivel === undefined || (fuente === 'b2b_ludoteca' && !nivel.admitido_en_ludoteca)) {
    throw new DatosResenaInvalidos([{ campo: 'nivel_id', mensaje: 'Elegí un nivel educativo válido.' }]);
  }
}

function validar(d: { calificacion: unknown; nivel_id: unknown; comentario: unknown }): DatosResena {
  const v = validarResena(d);
  if (!v.ok) throw new DatosResenaInvalidos(v.errores);
  return v.datos;
}

async function juegoVisible(repos: ResenasVerificadasRepository, productoId: string): Promise<JuegoAResenar> {
  const juego = await repos.juego(productoId);
  if (juego === null) throw new JuegoNoDisponible();
  return juego;
}

/** CU-15 pasos 1–4, A2, A3, A4 · Arma el formulario según la elegibilidad calculada en el servidor (RNF-02). */
export class VerFormularioResena {
  constructor(private readonly repo: ResenasVerificadasRepository) {}

  async ejecutar(usuarioId: string, productoId: string): Promise<FormularioResena> {
    const juego = await juegoVisible(this.repo, productoId);
    const [autor, resena, niveles] = await Promise.all([this.repo.nombreAutor(usuarioId), this.repo.miResena(usuarioId, productoId), this.repo.niveles()]);
    const base = { juego, autor, resena, niveles };
    if (resena !== null) {
      // A3 / A4: ya reseñó el juego. Editar no exige volver a acreditar el respaldo (no se puede cambiar).
      return resena.estado === 'hidden'
        ? { ...base, estado: 'moderada', mensaje: MENSAJE_MODERADA, respaldos: [] }
        : { ...base, estado: 'puede_editar', mensaje: null, respaldos: [] };
    }
    const respaldos = await this.repo.respaldos(usuarioId, productoId);
    if (respaldos.length === 0) return { ...base, estado: 'no_elegible', mensaje: MENSAJE_NO_ELEGIBLE, respaldos };
    return { ...base, estado: 'puede_publicar', mensaje: null, respaldos };
  }
}

/** CU-15 pasos 5–9 · Publica la reseña. Todo se revalida dentro de la transacción (paso 7, RNF-03). */
export class PublicarResenaVerificada {
  constructor(private readonly uow: UnidadDeTrabajoResenaVerificada) {}

  async ejecutar(e: {
    usuarioId: string;
    productoId: string;
    calificacion: unknown;
    nivel_id: unknown;
    comentario: unknown;
    respaldo: RespaldoElegido | undefined;
  }): Promise<{ id: string; numero: number; mensaje: string }> {
    const datos = validar(e);
    return this.uow.transaccion(async (repos) => {
      await juegoVisible(repos, e.productoId);
      const previa = await repos.bloquearPropia(e.usuarioId, e.productoId);
      if (previa !== null) {
        if (previa.estado === 'hidden') throw new ResenaModerada(MENSAJE_MODERADA); // A4
        throw new ResenaDuplicada(MENSAJE_DUPLICADA); // A3 / A6
      }
      const posibles = await repos.respaldos(e.usuarioId, e.productoId);
      if (posibles.length === 0) throw new ResenaNoElegible(MENSAJE_NO_ELEGIBLE); // A2
      const respaldo = resolverRespaldo(posibles, e.respaldo);
      if (respaldo === null) {
        throw new DatosResenaInvalidos([{ campo: 'respaldo', mensaje: 'Elegí con qué respaldo querés verificar tu reseña.' }]);
      }
      await exigirNivel(repos, datos.nivel_id, respaldo.tipo);

      const creada = await repos.insertar({ usuarioId: e.usuarioId, productoId: e.productoId, respaldo, calificacion: datos.calificacion, nivelId: datos.nivel_id, comentario: datos.comentario });
      if (creada === null) throw new ResenaDuplicada(MENSAJE_DUPLICADA); // A6: doble clic concurrente
      await repos.auditar({
        accion: 'review_published',
        resenaId: creada.id,
        actorId: e.usuarioId,
        antes: null,
        despues: {
          verification_source: respaldo.tipo,
          ...(respaldo.tipo === 'b2c_order' ? { order_id: respaldo.pedido_id } : { institution_id: respaldo.institucion_id }),
          rating: datos.calificacion,
          level_applied_id: datos.nivel_id,
          moderation_status: 'published',
        },
      });
      return { id: creada.id, numero: creada.numero, mensaje: MENSAJE_PUBLICADA };
    });
  }
}

/** CU-15 A3 · Editar la reseña propia (published o flagged). El respaldo no cambia; el Aval se pierde (V6). */
export class EditarMiResena {
  constructor(private readonly uow: UnidadDeTrabajoResenaVerificada) {}

  async ejecutar(e: { usuarioId: string; productoId: string; calificacion: unknown; nivel_id: unknown; comentario: unknown }): Promise<{ mensaje: string; aval_retirado: boolean }> {
    const datos = validar(e);
    return this.uow.transaccion(async (repos: ReposResenaVerificada) => {
      const juego = await juegoVisible(repos, e.productoId);
      const r = await repos.bloquearPropia(e.usuarioId, e.productoId);
      if (r === null) throw new ResenaNoEncontrada();
      if (r.estado === 'hidden') throw new ResenaModerada(MENSAJE_MODERADA); // A4
      await exigirNivel(repos, datos.nivel_id, r.fuente);

      await repos.actualizar(r.id, { calificacion: datos.calificacion, nivelId: datos.nivel_id, comentario: datos.comentario, quitarAval: r.aval });
      await repos.auditar({
        accion: 'review_updated',
        resenaId: r.id,
        actorId: e.usuarioId,
        antes: { rating: r.calificacion, level_applied_id: r.nivelId, comment: r.comentario, is_institutional_badge: r.aval },
        despues: { rating: datos.calificacion, level_applied_id: datos.nivel_id, comment: datos.comentario, is_institutional_badge: false },
      });
      if (r.aval) await repos.avisarBackofficeAvalPerdido({ numero: r.numero, juego: juego.nombre });
      return { mensaje: MENSAJE_ACTUALIZADA, aval_retirado: r.aval };
    });
  }
}
