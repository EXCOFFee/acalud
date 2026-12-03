import { PlantelNoVisible, SoloEncargadoApruebaPresupuesto } from '../domain/errores';
import type { DatosTransferenciaAcalud, PresupuestoPorAprobar } from '../domain/ports/aprobacion.repository';
import type { CicloFacturacion } from '../domain/ports/cotizaciones.repository';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type { EstadoCotizacion } from '../domain/ports/presupuestos.repository';
import { autorizarEncargado } from './plantel';

/** Paso 2 / A1: Encargado activo de ESA institución (docente → 403, ajeno → 404). */
export const autorizarAprobacion = (repos: ReposInstitucional, institucionId: string, usuarioId: string) =>
  autorizarEncargado(repos, institucionId, usuarioId, () => new SoloEncargadoApruebaPresupuesto());

/** CU-18 paso 1 · Presupuestos enviados y vigentes. Los vencidos pasan antes a 'expired' (A2). */
export class VerPresupuestosPorAprobar {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<PresupuestoPorAprobar[]> {
    return this.uow.transaccion(async (repos) => {
      await autorizarAprobacion(repos, input.institucionId, input.usuarioId);
      await repos.aprobacion.vencerPresupuestos(input.institucionId);
      return repos.aprobacion.porAprobar(input.institucionId);
    });
  }
}

/** Lo que ve el Encargado (paso 3): sin datos internos de Acalud (flota, stock, encargado). */
export interface PresupuestoParaEncargado {
  id: string;
  numero: number;
  estado: EstadoCotizacion;
  emitidoEn: Date;
  validaHasta: string | null;
  institucion: { razonSocial: string; cuit: string; entidadFacturacion: string | null };
  items: { titulo: string; cantidad: number }[];
  jornadas: number;
  ciclo: CicloFacturacion;
  precio: number | null;
  notas: string | null;
  tienePdf: boolean;
  /** Paso 6: solo mientras se puede aprobar (sent y vigente). */
  transferencia: (DatosTransferenciaAcalud & { referencia: string }) | null;
}

/**
 * CU-18 pasos 2–3 (+ A1, A2) · Resumen definitivo del presupuesto para el Encargado. Si venció,
 * pasa a 'expired' en el momento (A2) y se devuelve así, para que la pantalla ofrezca CU-17.
 */
export class VerPresupuestoEncargado {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly transferencia: DatosTransferenciaAcalud,
  ) {}

  async ejecutar(input: { institucionId: string; cotizacionId: string; usuarioId: string }): Promise<PresupuestoParaEncargado> {
    return this.uow.transaccion(async (repos) => {
      await autorizarAprobacion(repos, input.institucionId, input.usuarioId);
      await repos.aprobacion.vencerPresupuestos(input.institucionId);
      const d = await repos.presupuestos.detalle(input.cotizacionId);
      // Otra escuela: 404, sin revelar que existe.
      if (d === null || d.institucion.id !== input.institucionId) throw new PlantelNoVisible();
      return {
        id: d.id,
        numero: d.numero,
        estado: d.estado,
        emitidoEn: d.actualizadaEn,
        validaHasta: d.validaHasta,
        institucion: {
          razonSocial: d.institucion.razonSocial,
          cuit: d.institucion.cuit,
          entidadFacturacion: d.institucion.entidadFacturacion,
        },
        items: d.items.map((i) => ({ titulo: i.titulo, cantidad: i.cantidad })),
        jornadas: d.jornadas,
        ciclo: d.ciclo,
        precio: d.precio,
        notas: d.notas,
        tienePdf: d.tienePdf,
        transferencia: d.estado === 'sent' ? { ...this.transferencia, referencia: `Presupuesto #${d.numero}` } : null,
      };
    });
  }
}
