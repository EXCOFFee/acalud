import type { StorageProvider } from '../../../platform/storage/storage-provider.port';
import { PagoSinComprobante, SuscripcionNoEncontrada } from '../domain/errores';
import type { FichaSuscripcion, FiltroSuscripciones, FilaSuscripcion } from '../domain/ports/admin-suscripciones.repository';
import type { UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import { BUCKET_COMPROBANTES } from './aprobacion';

/** RNF-02: vida corta del enlace firmado al comprobante (segundos). */
const VIGENCIA_ENLACE = 300;

/** CU-34 pasos 1–3 · Bandeja de suscripciones con alertas priorizadas (RNF-01). Admin en el guard (A1). */
export class VerSuscripcionesAdmin {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}
  async ejecutar(f: FiltroSuscripciones): Promise<{ filas: FilaSuscripcion[]; total: number }> {
    return this.uow.transaccion((repos) => repos.adminSuscripciones.listar(f));
  }
}

/** CU-34 pasos 4–5 · Ficha: institución, contrato, pagos y checklist de flota disponible (FIFO). */
export class VerFichaSuscripcion {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}
  async ejecutar(id: string): Promise<FichaSuscripcion> {
    const f = await this.uow.transaccion((repos) => repos.adminSuscripciones.ficha(id));
    if (f === null) throw new SuscripcionNoEncontrada();
    return f;
  }
}

/** CU-34 paso 5 (RNF-02) · Visor seguro del comprobante de un pago. */
export class VerComprobanteAdmin {
  constructor(
    private readonly uow: UnidadDeTrabajoInstitucional,
    private readonly storage: StorageProvider,
  ) {}
  async ejecutar(suscripcionId: string, pagoId: string): Promise<{ url: string; expiraEnSegundos: number }> {
    const c = await this.uow.transaccion((repos) => repos.adminSuscripciones.comprobante(suscripcionId, pagoId));
    if (c === null) throw new SuscripcionNoEncontrada();
    if (c.ruta === null) throw new PagoSinComprobante();
    return { url: await this.storage.generarUrlFirmada(BUCKET_COMPROBANTES, c.ruta, VIGENCIA_ENLACE), expiraEnSegundos: VIGENCIA_ENLACE };
  }
}
