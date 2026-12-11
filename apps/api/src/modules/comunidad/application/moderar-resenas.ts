import { AvalNoElegible, ModeracionNoAplicable, MotivoModeracionInvalido, ResenaNoEncontrada } from '../domain/errores';
import { accionesPermitidas, type AccionResena, avalElegible, eventoPublicacion, validarMotivoOcultar } from '../domain/moderacion-resena';
import type {
  ContadoresResenas,
  FiltroResenas,
  ModeracionResenasRepository,
  ResenaBloqueada,
  ResenaDetalle,
  ResenaFila,
  UnidadDeTrabajoModeracion,
} from '../domain/ports/moderacion-resenas.repository';

async function bloquear(repo: ModeracionResenasRepository, id: string): Promise<ResenaBloqueada> {
  const r = await repo.bloquear(id); // paso 8: revalida existencia con la fila bloqueada
  if (r === null) throw new ResenaNoEncontrada();
  return r;
}

/** CU-35 paso 3 (A2) · Bandeja priorizada con contadores y filtros. */
export class VerBandejaResenas {
  constructor(private readonly uow: UnidadDeTrabajoModeracion) {}

  async ejecutar(f: FiltroResenas): Promise<{ contadores: ContadoresResenas; datos: ResenaFila[]; total: number }> {
    return this.uow.transaccion(async (repo) => ({ contadores: await repo.contadores(), ...(await repo.listar(f)) }));
  }
}

/** CU-35 paso 5 · Ficha de moderación con trazabilidad de verificación (RN-06), historial y acciones. */
export class VerResenaAdmin {
  constructor(private readonly uow: UnidadDeTrabajoModeracion) {}

  async ejecutar(id: string): Promise<ResenaDetalle & { acciones: AccionResena[] }> {
    const d = await this.uow.transaccion((repo) => repo.detalle(id));
    if (d === null) throw new ResenaNoEncontrada();
    return {
      ...d,
      acciones: accionesPermitidas({ estado: d.estado, fuente: d.fuente, institucionId: d.institucion?.id ?? null, aval: d.aval, revisionPendiente: d.revisionPendiente }),
    };
  }
}

/** CU-35 A3 · Aprobar una reportada o restituir una oculta (→ published), con nota opcional. */
export class PublicarResena {
  constructor(private readonly uow: UnidadDeTrabajoModeracion) {}

  async ejecutar(input: { id: string; actorId: string; nota?: string | undefined }): Promise<{ numero: number; accion: 'review_approved' | 'review_published' }> {
    const nota = input.nota?.trim() || null;
    return this.uow.transaccion(async (repo) => {
      const r = await bloquear(repo, input.id);
      if (r.estado === 'published') throw new ModeracionNoAplicable();
      const accion = eventoPublicacion(r.estado); // V29
      await repo.cambiarEstado(r.id, 'published');
      await repo.auditar({ accion, resenaId: r.id, actorId: input.actorId, antes: { estado: r.estado }, despues: { estado: 'published', ...(nota ? { nota } : {}) } });
      return { numero: r.numero, accion };
    });
  }
}

/**
 * CU-35 pasos 6–10 (A6) · Ocultar con motivo; revoca el aval (RN-35.1) y avisa al autor.
 * V118: también confirma el ocultamiento automático por datos de menores (la reseña ya está oculta).
 */
export class OcultarResena {
  constructor(private readonly uow: UnidadDeTrabajoModeracion) {}

  async ejecutar(input: { id: string; actorId: string; motivo: string }): Promise<{ numero: number }> {
    const e = validarMotivoOcultar(input.motivo);
    if (e) throw new MotivoModeracionInvalido(e);
    const motivo = input.motivo.trim();
    return this.uow.transaccion(async (repo) => {
      const r = await bloquear(repo, input.id);
      if (r.estado === 'hidden' && !r.revisionPendiente) throw new ModeracionNoAplicable();
      await repo.cambiarEstado(r.id, 'hidden');
      await repo.auditar({
        accion: 'review_hidden',
        resenaId: r.id,
        actorId: input.actorId,
        antes: { estado: r.estado, aval: r.aval },
        despues: { estado: 'hidden', aval: false, motivo },
      });
      await repo.avisarAutor({ destinatario: r.autorEmail, numero: r.numero, juego: r.juego, motivo }); // paso 9
      return { numero: r.numero };
    });
  }
}

/** CU-35 A4 / A5 · Otorgar o revocar el Distintivo de Aval Institucional. */
export class CambiarAvalResena {
  constructor(private readonly uow: UnidadDeTrabajoModeracion) {}

  async ejecutar(input: { id: string; actorId: string; otorgar: boolean }): Promise<{ numero: number; aval: boolean }> {
    return this.uow.transaccion(async (repo) => {
      const r = await bloquear(repo, input.id);
      if (input.otorgar) {
        if (!avalElegible(r)) throw new AvalNoElegible(); // A5 / RN-35.1
        if (r.aval) throw new ModeracionNoAplicable();
      } else if (!r.aval) throw new ModeracionNoAplicable();
      await repo.cambiarAval(r.id, input.otorgar);
      await repo.auditar({
        accion: 'review_institutional_badge_updated',
        resenaId: r.id,
        actorId: input.actorId,
        antes: { aval: r.aval },
        despues: { aval: input.otorgar },
      });
      return { numero: r.numero, aval: input.otorgar };
    });
  }
}
