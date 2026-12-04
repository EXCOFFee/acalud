import type { StorageProvider } from '../../../platform/storage/storage-provider.port';
import { PagoSinComprobante, PlantelNoVisible, SoloEncargadoVeSuscripcion } from '../domain/errores';
import type { ReposInstitucional, UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type {
  CotizacionVista,
  EscuelaEncargada,
  PagoVista,
  SuscripcionVista,
} from '../domain/ports/suscripcion.repository';
import { BUCKET_COMPROBANTES } from './aprobacion';
import { autorizarEncargado } from './plantel';

/** RNF-02: vida corta del enlace firmado al comprobante (segundos). */
const VIGENCIA_ENLACE = 300;

/** Paso 2 / A1 / RN-37.5: Encargado activo de ESA institución (docente → 403, ajeno → 404). */
export const autorizarVistaSuscripcion = (repos: ReposInstitucional, institucionId: string, usuarioId: string) =>
  autorizarEncargado(repos, institucionId, usuarioId, () => new SoloEncargadoVeSuscripcion());

/** CU-37 A7: escuelas donde el usuario es Encargado activo (para el selector). */
export class VerEscuelasEncargadas {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(usuarioId: string): Promise<EscuelaEncargada[]> {
    return this.uow.transaccion((repos) => repos.suscripcion.escuelasComoEncargado(usuarioId));
  }
}

export interface VistaLudoteca {
  suscripcion: SuscripcionVista | null;
  /** Paso 3 Bloque 3 / A6: solo en active o past_due y sin comprobante vigente para el próximo período. */
  puedeInformarRenovacion: boolean;
  cotizaciones: CotizacionVista[];
  pagos: PagoVista[];
}

/**
 * CU-37 pasos 1–3 (A1, A2, A6) · Suscripción, cotizaciones y pagos de la institución. Solo
 * consulta: no cambia la suscripción ni las cotizaciones (RN-37.1, RN-37.4). Única excepción, la
 * misma que en CU-18 A2: los presupuestos enviados con vigencia vencida se muestran ya como vencidos.
 */
export class VerLudoteca {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(input: { institucionId: string; usuarioId: string }): Promise<VistaLudoteca> {
    return this.uow.transaccion(async (repos) => {
      await autorizarVistaSuscripcion(repos, input.institucionId, input.usuarioId);
      await repos.aprobacion.vencerPresupuestos(input.institucionId);
      const suscripcion = await repos.suscripcion.suscripcionActual(input.institucionId);
      return {
        suscripcion,
        puedeInformarRenovacion:
          suscripcion !== null &&
          (suscripcion.estado === 'active' || suscripcion.estado === 'past_due') &&
          suscripcion.proximoVencimiento !== null &&
          !suscripcion.proximoPeriodoInformado,
        cotizaciones: await repos.suscripcion.cotizaciones(input.institucionId),
        pagos: await repos.suscripcion.pagos(input.institucionId),
      };
    });
  }
}

/** CU-37 paso 3 (visor seguro, RNF-02) · Enlace firmado y de vida corta al comprobante de un pago propio. */
export class VerComprobantePago {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly storage: StorageProvider,
  ) {}

  async ejecutar(input: { institucionId: string; pagoId: string; usuarioId: string }): Promise<{ url: string; expiraEnSegundos: number }> {
    const c = await this.uow.transaccion(async (repos) => {
      await autorizarVistaSuscripcion(repos, input.institucionId, input.usuarioId);
      return repos.suscripcion.comprobante(input.institucionId, input.pagoId);
    });
    if (c === null) throw new PlantelNoVisible(); // pago de otra escuela: 404 sin revelarlo
    if (c.ruta === null) throw new PagoSinComprobante();
    return { url: await this.storage.generarUrlFirmada(BUCKET_COMPROBANTES, c.ruta, VIGENCIA_ENLACE), expiraEnSegundos: VIGENCIA_ENLACE };
  }
}
