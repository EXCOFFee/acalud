import type { StorageProvider } from '../../../platform/storage/storage-provider.port';
import { OrdenNoEncontrada, OrdenSinComprobante, RangoDeFechasInvalido } from '../domain/errores';
import type {
  DetalleOrdenHistorial,
  FiltroHistorial,
  HistorialRepository,
  OrdenHistorial,
  ResultadoPaginado,
} from '../domain/ports/historial.repository';
import { BUCKET_COMPROBANTES } from './admin-ordenes';
import { type EmisorComprobante, generarPdfComprobante } from './generar-pdf-comprobante';

/** RNF-02: vida corta del enlace firmado (segundos). */
const VIGENCIA_ENLACE = 300;

/** CU-13 pasos 3–8 · Historial paginado y ficha de detalle del comprador (RN-13.1: solo lo propio). */
export class VerHistorial {
  constructor(private readonly historialRepo: HistorialRepository) {}

  async ejecutar(usuarioId: string, filtro: FiltroHistorial): Promise<ResultadoPaginado<OrdenHistorial>> {
    if (filtro.desde && filtro.hasta && filtro.desde > filtro.hasta) throw new RangoDeFechasInvalido();
    return this.historialRepo.listar(usuarioId, filtro);
  }

  async detalle(usuarioId: string, ordenId: string): Promise<DetalleOrdenHistorial> {
    const detalle = await this.historialRepo.detalle(usuarioId, ordenId);
    if (!detalle) throw new OrdenNoEncontrada();
    return detalle;
  }
}

/** CU-13 paso 8 / RNF-02 · Ver el comprobante propio: solo con un enlace firmado y temporal. */
export class VerComprobanteDelPedido {
  constructor(
    private readonly historialRepo: HistorialRepository,
    private readonly storage: StorageProvider,
  ) {}

  async ejecutar(usuarioId: string, ordenId: string): Promise<{ url: string; expiraEnSegundos: number }> {
    const ruta = await this.historialRepo.rutaComprobante(usuarioId, ordenId);
    if (ruta === null) throw new OrdenSinComprobante();
    return { url: await this.storage.generarUrlFirmada(BUCKET_COMPROBANTES, ruta, VIGENCIA_ENLACE), expiraEnSegundos: VIGENCIA_ENLACE };
  }
}

/** CU-13 A4 · Comprobante resumen en PDF. No escribe nada en la base. */
export class DescargarComprobanteResumen {
  constructor(
    private readonly historialRepo: HistorialRepository,
    private readonly emisor: EmisorComprobante,
  ) {}

  async ejecutar(usuarioId: string, ordenId: string): Promise<{ numero: string; pdf: Buffer }> {
    const detalle = await this.historialRepo.detalle(usuarioId, ordenId);
    if (!detalle) throw new OrdenNoEncontrada();
    return { numero: detalle.numero, pdf: await generarPdfComprobante(detalle, this.emisor) };
  }
}
