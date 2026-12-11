import { JuegoNoDisponible, MotivoReporteInvalido, ReporteDuplicado, ResenaNoEncontrada } from '../domain/errores';
import type { ResenasPublicasRepository, UnidadDeTrabajoReportes } from '../domain/ports/resenas-publicas.repository';
import { ACCION_AUTO_OCULTA, type MotivoReporte, normalizarDetalle, ocultaAlReportar, type ResenaPublica } from '../domain/resena-publica';

/** CU-07 · paso 7, bloque de Comunidad: reseñas visibles del juego, paginadas. */
export class VerResenasDeJuego {
  constructor(private readonly repo: ResenasPublicasRepository) {}

  async ejecutar(e: { productoId: string; pagina: number; tamanio: number; usuarioId: string | null }): Promise<{
    datos: ResenaPublica[];
    paginacion: { pagina: number; tamanio: number; total: number };
  }> {
    if (!(await this.repo.juegoActivo(e.productoId))) throw new JuegoNoDisponible();
    const { datos, total } = await this.repo.listar(e.productoId, e.pagina, e.tamanio, e.usuarioId);
    return { datos, paginacion: { pagina: e.pagina, tamanio: e.tamanio, total } };
  }
}

/**
 * CU-07 · A5: reportar una reseña. La pasa a `flagged` (sigue visible, V7) y audita el motivo (V40).
 * V118: si el motivo es `datos_menores`, la oculta en la misma transacción y la deja pendiente de revisión.
 */
export class ReportarResena {
  constructor(private readonly uow: UnidadDeTrabajoReportes) {}

  async ejecutar(e: { resenaId: string; usuarioId: string; motivo: MotivoReporte; detalle: string | undefined }): Promise<void> {
    const d = normalizarDetalle(e.motivo, e.detalle);
    if (!d.ok) throw new MotivoReporteInvalido(d.mensaje);
    await this.uow.transaccion(async (repo) => {
      const r = await repo.bloquearVisible(e.resenaId);
      if (r === null) throw new ResenaNoEncontrada();
      if (!(await repo.registrarReporte(e.resenaId, e.usuarioId))) throw new ReporteDuplicado();
      const antes = { estado: r.estado, aval: r.aval };
      if (ocultaAlReportar(e.motivo)) {
        await repo.ocultarPorReporte(e.resenaId);
        await repo.auditar({ accion: ACCION_AUTO_OCULTA, resenaId: e.resenaId, actorId: e.usuarioId, antes, despues: { estado: 'hidden', aval: false }, motivo: e.motivo, detalle: d.detalle });
        return;
      }
      // Si ya estaba reportada por otra persona, queda `flagged`: solo se suma el reporte y la auditoría.
      if (r.estado === 'published') await repo.marcarReportada(e.resenaId);
      await repo.auditar({ accion: 'review_flagged', resenaId: e.resenaId, actorId: e.usuarioId, antes, despues: { estado: 'flagged', aval: r.aval }, motivo: e.motivo, detalle: d.detalle });
    });
  }
}
