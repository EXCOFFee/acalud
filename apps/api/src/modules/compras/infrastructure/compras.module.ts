import { Logger, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../../platform/db/pg.module';
import { CalcularEnvio } from '../application/calcular-envio';
import { IniciarCheckout } from '../application/iniciar-checkout';
import { ProcesarPago } from '../application/procesar-pago';
import { VencerOrdenes } from '../application/vencer-ordenes';
import { VencimientoOrdenesWorker } from './vencimiento-ordenes.worker';
import { CotizarCarrito, FusionarCarrito, OperarCarrito, QuitarLinea, VerCarrito } from '../application/carrito';
import {
  CARRITO_REPOSITORY,
  CARRITO_TRANSACCIONAL,
  type CarritoRepository,
  type CarritoTransaccional,
} from '../domain/ports/carrito.repository';
import { ENVIO_REPOSITORY, type EnvioRepository } from '../domain/ports/envio.repository';
import {
  UNIDAD_DE_TRABAJO_COMPRAS,
  type UnidadDeTrabajoCompras,
} from '../domain/ports/checkout.repository';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../../../platform/pagos/payment-provider.port';
import { CarritoController } from './http/carrito.controller';
import { CheckoutController } from './http/checkout.controller';
import { EnvioController } from './http/envio.controller';
import { CarritoRepositoryPg, CarritoTransaccionalPg } from './persistencia/carrito.repository.pg';
import { EnvioRepositoryPg } from './persistencia/envio.repository.pg';
import { UnidadDeTrabajoComprasPg } from './persistencia/unidad-de-trabajo.pg';
import { DescargarComprobanteResumen, VerComprobanteDelPedido, VerHistorial } from '../application/ver-historial';
import type { EmisorComprobante } from '../application/generar-pdf-comprobante';
import { HistorialController } from './http/historial.controller';
import { HistorialRepositoryPg } from './persistencia/historial.repository.pg';
import { HistorialRepository } from '../domain/ports/historial.repository';
import { VerSeguimientoPedido } from '../application/ver-seguimiento-pedido';
import type { TrackingRepository } from '../domain/ports/tracking.repository';
import { TrackingRepositoryPg } from './persistencia/tracking.repository.pg';
import { SHIPPING_PROVIDER, type ShippingProvider } from '../domain/ports/shipping-provider.port';
import { crearShippingProvider } from './shipping-provider.factory';
import { AvanzarOrden, CancelarOrden, CorregirTrackingOrden, VerBandejaOrdenes, VerComprobanteOrden, VerOrdenAdmin } from '../application/admin-ordenes';
import { AdminOrdenesController } from './http/admin-ordenes.controller';
import { STORAGE_PROVIDER, type StorageProvider } from '../../../platform/storage/storage-provider.port';
import { AdjuntarComprobantePedido, VerMediosDePago } from '../application/comprobante-pedido';
import { leerDatosTransferencia } from '../domain/transferencia';

/** Membrete del comprobante (CU-13 A4): mismas variables de entorno que usa CU-33. */
function leerEmisor(entorno: Record<string, string | undefined>): EmisorComprobante {
  const leer = (clave: string): string | null => entorno[clave]?.trim() || null;
  return {
    razonSocial: leer('ACALUD_RAZON_SOCIAL'),
    cuit: leer('ACALUD_CUIT'),
    domicilio: leer('ACALUD_DOMICILIO_FISCAL'),
    condicionIva: leer('ACALUD_CONDICION_IVA'),
  };
}

export const HISTORIAL_REPOSITORY = Symbol('HistorialRepository');
export const TRACKING_REPOSITORY = Symbol('TrackingRepository');

/**
 * BC3 · Compras. Carrito (CU-010) con cálculo de precios server-side + los puertos de pago y
 * envío (fakes en Etapa 1). Los casos de uso son clases framework-agnósticas cableadas por
 * useFactory. `ShippingProvider` vive acá mismo (no en un módulo `logistica` aparte): la regla
 * de fronteras (ADR-002) prohíbe que otro BC lo importe, y ningún otro BC lo necesita hoy.
 */
@Module({
  controllers: [CarritoController, CheckoutController, HistorialController, EnvioController, AdminOrdenesController],
  providers: [
    {
      provide: CARRITO_REPOSITORY,
      useFactory: (pool: Pool): CarritoRepository => new CarritoRepositoryPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: UNIDAD_DE_TRABAJO_COMPRAS,
      useFactory: (pool: Pool): UnidadDeTrabajoCompras => new UnidadDeTrabajoComprasPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: CARRITO_TRANSACCIONAL,
      useFactory: (pool: Pool): CarritoTransaccional => new CarritoTransaccionalPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: VerCarrito,
      useFactory: (repo: CarritoRepository): VerCarrito => new VerCarrito(repo),
      inject: [CARRITO_REPOSITORY],
    },
    {
      provide: CotizarCarrito,
      useFactory: (repo: CarritoRepository): CotizarCarrito => new CotizarCarrito(repo),
      inject: [CARRITO_REPOSITORY],
    },
    {
      provide: OperarCarrito,
      useFactory: (uow: CarritoTransaccional): OperarCarrito => new OperarCarrito(uow),
      inject: [CARRITO_TRANSACCIONAL],
    },
    {
      provide: QuitarLinea,
      useFactory: (uow: CarritoTransaccional): QuitarLinea => new QuitarLinea(uow),
      inject: [CARRITO_TRANSACCIONAL],
    },
    {
      provide: FusionarCarrito,
      useFactory: (uow: CarritoTransaccional): FusionarCarrito => new FusionarCarrito(uow),
      inject: [CARRITO_TRANSACCIONAL],
    },
    {
      provide: IniciarCheckout,
      // CU-11 ↔ CU-12: el checkout cobra la misma cotización que muestra /shipping/calculate.
      // CU-12 A2 (V50): datos para transferir desde las variables de entorno de CU-18.
      useFactory: (
        uow: UnidadDeTrabajoCompras,
        pagos: PaymentProvider,
        envio: CalcularEnvio,
      ): IniciarCheckout => new IniciarCheckout(uow, pagos, envio, leerDatosTransferencia(process.env)),
      inject: [UNIDAD_DE_TRABAJO_COMPRAS, PAYMENT_PROVIDER, CalcularEnvio],
    },
    { provide: VerMediosDePago, useFactory: (): VerMediosDePago => new VerMediosDePago(leerDatosTransferencia(process.env)) },
    {
      provide: AdjuntarComprobantePedido,
      useFactory: (uow: UnidadDeTrabajoCompras, storage: StorageProvider): AdjuntarComprobantePedido =>
        new AdjuntarComprobantePedido(uow, storage),
      inject: [UNIDAD_DE_TRABAJO_COMPRAS, STORAGE_PROVIDER],
    },
    {
      provide: VencerOrdenes,
      useFactory: (uow: UnidadDeTrabajoCompras): VencerOrdenes =>
        new VencerOrdenes(uow, () => new Date(), (id, error) =>
          new Logger('VencerOrdenes').error(`Orden ${id}: ${error instanceof Error ? error.message : String(error)}`),
        ),
      inject: [UNIDAD_DE_TRABAJO_COMPRAS],
    },
    VencimientoOrdenesWorker,
    {
      provide: ProcesarPago,
      useFactory: (uow: UnidadDeTrabajoCompras, pagos: PaymentProvider): ProcesarPago =>
        new ProcesarPago(uow, pagos),
      inject: [UNIDAD_DE_TRABAJO_COMPRAS, PAYMENT_PROVIDER],
    },
    {
      provide: HISTORIAL_REPOSITORY,
      useFactory: (pool: Pool): HistorialRepository => new HistorialRepositoryPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: VerHistorial,
      useFactory: (repo: HistorialRepository): VerHistorial => new VerHistorial(repo),
      inject: [HISTORIAL_REPOSITORY],
    },
    {
      provide: VerComprobanteDelPedido,
      useFactory: (repo: HistorialRepository, storage: StorageProvider): VerComprobanteDelPedido =>
        new VerComprobanteDelPedido(repo, storage),
      inject: [HISTORIAL_REPOSITORY, STORAGE_PROVIDER],
    },
    {
      provide: DescargarComprobanteResumen,
      useFactory: (repo: HistorialRepository): DescargarComprobanteResumen => new DescargarComprobanteResumen(repo, leerEmisor(process.env)),
      inject: [HISTORIAL_REPOSITORY],
    },
    {
      provide: TRACKING_REPOSITORY,
      useFactory: (pool: Pool): TrackingRepository => new TrackingRepositoryPg(pool),
      inject: [PG_POOL],
    },
    // Singleton simple: sin estado propio, pero coherente con el resto de los adapters fake.
    { provide: SHIPPING_PROVIDER, useFactory: () => crearShippingProvider() },
    {
      provide: VerSeguimientoPedido,
      // CU-14 A3 (V53, V59): dirección y horario del punto de retiro desde el entorno.
      useFactory: (repo: TrackingRepository, shipping: ShippingProvider): VerSeguimientoPedido =>
        new VerSeguimientoPedido(repo, shipping, {
          direccion: process.env.ACALUD_PUNTO_RETIRO?.trim() || null,
          horario: process.env.ACALUD_HORARIO_RETIRO?.trim() || null,
        }),
      inject: [TRACKING_REPOSITORY, SHIPPING_PROVIDER],
    },
    {
      provide: ENVIO_REPOSITORY,
      useFactory: (pool: Pool): EnvioRepository => new EnvioRepositoryPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: CalcularEnvio,
      useFactory: (repo: EnvioRepository, shipping: ShippingProvider): CalcularEnvio =>
        // V53: el retiro en el punto Acalud se ofrece solo si ACALUD_PUNTO_RETIRO está cargada.
        new CalcularEnvio(repo, shipping, {
          advertir: (m) => new Logger('Envio').warn(m),
          puntoRetiro: process.env.ACALUD_PUNTO_RETIRO ?? null,
        }),
      inject: [ENVIO_REPOSITORY, SHIPPING_PROVIDER],
    },
    // CU-32 (v2): Backoffice de órdenes B2C y despachos.
    {
      provide: VerBandejaOrdenes,
      useFactory: (uow: UnidadDeTrabajoCompras): VerBandejaOrdenes => new VerBandejaOrdenes(uow),
      inject: [UNIDAD_DE_TRABAJO_COMPRAS],
    },
    {
      provide: VerOrdenAdmin,
      useFactory: (uow: UnidadDeTrabajoCompras): VerOrdenAdmin => new VerOrdenAdmin(uow),
      inject: [UNIDAD_DE_TRABAJO_COMPRAS],
    },
    {
      provide: AvanzarOrden,
      useFactory: (uow: UnidadDeTrabajoCompras): AvanzarOrden => new AvanzarOrden(uow),
      inject: [UNIDAD_DE_TRABAJO_COMPRAS],
    },
    {
      provide: CancelarOrden,
      useFactory: (uow: UnidadDeTrabajoCompras): CancelarOrden => new CancelarOrden(uow),
      inject: [UNIDAD_DE_TRABAJO_COMPRAS],
    },
    {
      provide: CorregirTrackingOrden,
      useFactory: (uow: UnidadDeTrabajoCompras): CorregirTrackingOrden => new CorregirTrackingOrden(uow),
      inject: [UNIDAD_DE_TRABAJO_COMPRAS],
    },
    {
      provide: VerComprobanteOrden,
      useFactory: (uow: UnidadDeTrabajoCompras, storage: StorageProvider): VerComprobanteOrden => new VerComprobanteOrden(uow, storage),
      inject: [UNIDAD_DE_TRABAJO_COMPRAS, STORAGE_PROVIDER],
    },
  ],
})
export class ComprasModule {}
