import type { UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';

/**
 * V1 · Vencimiento automático de cotizaciones (CU-17/CU-18 A2). Hasta ahora una cotización `sent`
 * pasaba a `expired` solo cuando alguien la abría; el job la vence aunque nadie entre, y deja un
 * evento de auditoría por cada una. El paso a `past_due` de las suscripciones sigue siendo MANUAL
 * (CU-34): no se toca acá.
 */
export class VencerPresupuestos {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(): Promise<{ vencidos: number }> {
    return this.uow.transaccion(async (repos) => {
      const vencidos = await repos.aprobacion.vencerTodos();
      for (const q of vencidos) {
        await repos.auditoria.registrar({
          tipo: 'quote_expired',
          sujetoTipo: 'b2b_quotes',
          sujetoId: q.id,
          actorId: null,
          modulo: 'b2b',
          datos: { numero: q.numero, institucion_id: q.institucionId },
        });
      }
      return { vencidos: vencidos.length };
    });
  }
}
