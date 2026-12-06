import { detectarTipoReal } from '../../../platform/archivos/tipo-real';
import type { StorageProvider } from '../../../platform/storage/storage-provider.port';
import { ComprobanteInvalido, ComprobanteNoAdmitido, OrdenNoEncontrada } from '../domain/errores';
import type { UnidadDeTrabajoCompras } from '../domain/ports/checkout.repository';
import { type DatosTransferencia, VIGENCIA_TRANSFERENCIA_HORAS } from '../domain/transferencia';
import { BUCKET_COMPROBANTES } from './admin-ordenes';

/** CU-12 A2: tope del comprobante. */
export const TAMANIO_MAXIMO_COMPROBANTE = 5 * 1024 * 1024;

/**
 * CU-12 A2 / CU-13 A3 (V51) · Adjuntar el comprobante de una transferencia a una orden propia que
 * sigue `pending`. RNF-02: PDF, JPG o PNG por su firma real (no por el Content-Type), hasta 5 MB,
 * en el bucket PRIVADO de comprobantes (se guarda la ruta, nunca una URL pública). Si ya había uno,
 * se reemplaza y el anterior se borra (best-effort).
 */
export class AdjuntarComprobantePedido {
  constructor(
    private readonly uow: UnidadDeTrabajoCompras,
    private readonly storage: StorageProvider,
  ) {}

  async ejecutar(input: { cuentaId: string; pedidoId: string; archivo: Buffer | null }): Promise<{ numero: string }> {
    const archivo = input.archivo;
    if (archivo === null || archivo.length === 0) throw new ComprobanteInvalido('Adjuntá el comprobante de la transferencia.');
    if (archivo.length > TAMANIO_MAXIMO_COMPROBANTE) throw new ComprobanteInvalido('El comprobante no puede superar los 5 MB.');
    const tipo = detectarTipoReal(archivo);
    if (tipo === null) throw new ComprobanteInvalido('El comprobante debe ser un PDF, JPG o PNG.');

    // Antes de subir: que la orden sea propia, por transferencia y siga pendiente.
    await this.uow.transaccion(async (repos) => this.exigir(await repos.pedidos.bloquearPropia(input.pedidoId, input.cuentaId)));

    const ruta = `pedidos/${input.pedidoId}/comprobante-${Date.now()}.${tipo.extension}`;
    await this.storage.subirArchivo(BUCKET_COMPROBANTES, ruta, archivo, tipo.tipo);
    try {
      const { numero, anterior } = await this.uow.transaccion(async (repos) => {
        const o = this.exigir(await repos.pedidos.bloquearPropia(input.pedidoId, input.cuentaId)); // revalida con la fila bloqueada
        await repos.pedidos.guardarComprobante(o.id, ruta);
        await repos.auditoria.registrar({
          tipo: 'order_transfer_receipt_uploaded',
          sujetoId: o.id,
          actorId: input.cuentaId,
          modulo: 'b2c',
          datos: { numero: o.numero, reemplaza: o.comprobante !== null },
        });
        // CU-13 A3: avisar al Backoffice que hay un comprobante para validar (CU-32).
        for (const admin of await repos.pedidos.correosBackoffice()) {
          await repos.outbox.encolar({ tipo: 'comprobante_pedido_cargado', destinatario: admin, payload: { numero: o.numero } });
        }
        return { numero: o.numero, anterior: o.comprobante };
      });
      if (anterior !== null) await this.storage.eliminarArchivo(BUCKET_COMPROBANTES, anterior).catch(() => undefined);
      return { numero };
    } catch (e) {
      await this.storage.eliminarArchivo(BUCKET_COMPROBANTES, ruta).catch(() => undefined);
      throw e;
    }
  }

  private exigir<T extends { estado: string; medio: string }>(o: T | null): T {
    if (o === null) throw new OrdenNoEncontrada();
    if (o.medio !== 'bank_transfer' || o.estado !== 'pending') throw new ComprobanteNoAdmitido();
    return o;
  }
}

/** CU-12 paso 3 (Paso 2 del checkout) · Medios de pago disponibles y datos de la transferencia (A2). */
export class VerMediosDePago {
  constructor(private readonly transferencia: DatosTransferencia | null) {}

  ejecutar(): { mercado_pago: boolean; transferencia: (DatosTransferencia & { vigencia_horas: number }) | null } {
    return {
      mercado_pago: true,
      transferencia: this.transferencia ? { ...this.transferencia, vigencia_horas: VIGENCIA_TRANSFERENCIA_HORAS } : null,
    };
  }
}
