import { describe, expect, it } from 'vitest';
import { CalcularEnvio } from '../../src/modules/compras/application/calcular-envio';
import { IniciarCheckout, type IniciarCheckoutInput } from '../../src/modules/compras/application/iniciar-checkout';
import type { LineaConJuego } from '../../src/modules/compras/domain/carrito';
import {
  CarritoNoCheckouteable,
  ImportesActualizados,
  PagoIndisponible,
  ProveedorLogisticoNoDisponible,
  StockAlConfirmar,
  TransferenciaNoDisponible,
} from '../../src/modules/compras/domain/errores';
import type { NuevoPedido } from '../../src/modules/compras/domain/pedido';
import type { ReposCheckout, UnidadDeTrabajoCompras } from '../../src/modules/compras/domain/ports/checkout.repository';
import type { EnvioRepository } from '../../src/modules/compras/domain/ports/envio.repository';
import type { DatosTransferencia } from '../../src/modules/compras/domain/transferencia';
import type { CrearPreferenciaInput, PaymentProvider } from '../../src/platform/pagos/payment-provider.port';
import type { CotizarInput, ShippingProvider } from '../../src/modules/compras/domain/ports/shipping-provider.port';

const linea = (juego_id: string, cantidad: number, stock = 100): LineaConJuego => ({
  juego_id,
  nombre: `Juego ${juego_id}`,
  cantidad,
  precio_lista: 1000,
  stock_actual: stock,
  tramos: [],
  activo: true,
});

/**
 * UoW falsa: la primera lectura del carrito es la previa (sin bloqueo) y la segunda la de la
 * transacción (con bloqueo). Así se simula un cambio entre la cotización y la confirmación.
 */
class UowFake implements UnidadDeTrabajoCompras {
  creado: NuevoPedido | null = null;
  descontado: string[] = [];
  vaciado = false;
  correos: { tipo: string; destinatario: string }[] = [];
  auditados: string[] = [];
  constructor(
    private readonly previa: LineaConJuego[],
    private readonly bloqueada: LineaConJuego[] = previa,
  ) {}

  async transaccion<T>(fn: (repos: ReposCheckout) => Promise<T>): Promise<T> {
    const repos = {
      carrito: {
        leer: async () => this.previa,
        leerBloqueando: async () => this.bloqueada,
        vaciarDeCuenta: async () => {
          this.vaciado = true;
        },
      },
      stock: {
        decrementar: async (id: string) => {
          this.descontado.push(id);
          return true;
        },
        movimientoVenta: async () => undefined,
      },
      pedidos: {
        crear: async (datos: NuevoPedido) => {
          this.creado = datos;
          return { id: 'ped-1', numero: 'ACA-1' };
        },
        guardarPreferencia: async () => undefined,
        correoDeCuenta: async () => 'comprador@test.com',
        correosBackoffice: async () => ['admin1@acalud.test', 'admin2@acalud.test'],
      },
      outbox: {
        encolar: async (e: { tipo: string; destinatario: string }) => {
          this.correos.push({ tipo: e.tipo, destinatario: e.destinatario });
        },
      },
      auditoria: {
        registrar: async (e: { tipo: string }) => {
          this.auditados.push(e.tipo);
        },
      },
    } as unknown as ReposCheckout;
    return fn(repos);
  }
}

class PagosFake implements PaymentProvider {
  monto: number | null = null;
  constructor(private readonly caido = false) {}
  async crearPreferencia(input: CrearPreferenciaInput) {
    if (this.caido) throw new Error('MP 500');
    this.monto = input.monto_total;
    return { preferencia_id: 'pref-1', init_point: 'https://pago.test/1' };
  }
  async consultarPago(): Promise<never> {
    throw new Error('no usado');
  }
}

/** Cotizador falso: 100 por kg iniciado; o siempre falla. */
class EnvioFake implements ShippingProvider {
  llamadas = 0;
  constructor(private readonly caido = false) {}
  async cotizar(input: CotizarInput) {
    this.llamadas++;
    if (this.caido) throw new Error('timeout');
    return { monto: Math.ceil(input.peso_gramos / 1000) * 100, origen: 'local_fallback' as const };
  }
  async consultarTracking(): Promise<never> {
    throw new Error('no usado');
  }
}

const pesos: EnvioRepository = {
  obtenerDatos: async (ids) =>
    new Map(ids.map((id) => [id, { activo: true, pesoGramos: 1500, largoCm: null, anchoCm: null, altoCm: null }])),
};

const BANCO: DatosTransferencia = { cbu: '0000003100000000000001', alias: 'ACALUD.JUEGOS', cuit: '30-12345678-9', titular: 'Acalud SRL' };

function checkout(
  uow: UowFake,
  opciones: { pagos?: PagosFake; envio?: EnvioFake; banco?: DatosTransferencia | null; puntoRetiro?: string | null } = {},
): IniciarCheckout {
  const envio = new CalcularEnvio(pesos, opciones.envio ?? new EnvioFake(), { puntoRetiro: opciones.puntoRetiro ?? null });
  return new IniciarCheckout(uow, opciones.pagos ?? new PagosFake(), envio, opciones.banco === undefined ? BANCO : opciones.banco);
}

const INPUT: IniciarCheckoutInput = {
  cuentaId: 'u1',
  medioPago: 'mercado_pago',
  modalidadEnvio: 'home_delivery',
  codigoPostal: '1900',
  domicilio: { calle: 'A', numero: '1', codigo_postal: '1900', provincia: 'BA', localidad: 'LP' },
  totalEsperado: 2300,
};

describe('IniciarCheckout v2 · Mercado Pago (paso 6–7)', () => {
  it('cobra la cotización del servidor, reserva stock, vacía el carrito y crea la preferencia', async () => {
    const uow = new UowFake([linea('j1', 2)]); // 2 × 1,5 kg = 3 kg → 300
    const pagos = new PagosFake();
    const r = await checkout(uow, { pagos }).ejecutar(INPUT);
    expect(uow.creado?.envio_costo).toBe(300);
    expect(uow.creado?.monto_total).toBe(2300);
    expect(uow.creado?.medio_pago).toBe('mercado_pago');
    expect(pagos.monto).toBe(2300);
    expect(uow.descontado).toEqual(['j1']);
    expect(uow.vaciado).toBe(true);
    expect(uow.auditados).toEqual(['order_created']);
    expect(r).toMatchObject({ numero: 'ACA-1', init_point: 'https://pago.test/1', transferencia: null });
    expect(r.resumen).toEqual({ subtotal: 2000, descuento_total: 0, envio_costo: 300, total: 2300 });
  });

  it('si el carrito cambió entre la cotización y la transacción, rechaza sin crear la orden', async () => {
    const uow = new UowFake([linea('j1', 1)], [linea('j1', 5)]);
    await expect(checkout(uow).ejecutar(INPUT)).rejects.toBeInstanceOf(CarritoNoCheckouteable);
    expect(uow.creado).toBeNull();
  });

  it('el orden de las líneas no cuenta como cambio', async () => {
    const uow = new UowFake([linea('j1', 1), linea('j2', 1)], [linea('j2', 1), linea('j1', 1)]);
    await checkout(uow).ejecutar({ ...INPUT, totalEsperado: 2000 + 300 });
    expect(uow.creado).not.toBeNull();
  });

  it('A3 · un juego se agotó al confirmar → StockAlConfirmar con su nombre, sin orden ni descuento', async () => {
    const uow = new UowFake([linea('j1', 2), linea('j2', 1)], [linea('j1', 2, 1), linea('j2', 1)]);
    const error = await checkout(uow).ejecutar(INPUT).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StockAlConfirmar);
    expect((error as StockAlConfirmar).juegos).toEqual([{ juego_id: 'j1', nombre: 'Juego j1', disponible: 1 }]);
    expect(uow.creado).toBeNull();
    expect(uow.descontado).toEqual([]);
  });

  it('A3 · un juego desactivado figura con 0 disponibles', async () => {
    const uow = new UowFake([{ ...linea('j1', 1), activo: false }]);
    const error = await checkout(uow).ejecutar(INPUT).catch((e: unknown) => e);
    expect((error as StockAlConfirmar).juegos[0]?.disponible).toBe(0);
  });

  it('A7 · cambió un importe → ImportesActualizados con el resumen nuevo y sin crear la orden', async () => {
    const uow = new UowFake([linea('j1', 2)]);
    const error = await checkout(uow).ejecutar({ ...INPUT, totalEsperado: 2100 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ImportesActualizados);
    expect((error as ImportesActualizados).resumen.total).toBe(2300);
    expect(uow.creado).toBeNull();
    expect(uow.descontado).toEqual([]);
  });

  it('A8 · Mercado Pago no responde → PagoIndisponible (la transacción real hace rollback)', async () => {
    const uow = new UowFake([linea('j1', 2)]);
    await expect(checkout(uow, { pagos: new PagosFake(true) }).ejecutar(INPUT)).rejects.toBeInstanceOf(PagoIndisponible);
  });

  it('cotizador caído → ProveedorLogisticoNoDisponible (503) y no se crea la orden', async () => {
    const uow = new UowFake([linea('j1', 1)]);
    await expect(checkout(uow, { envio: new EnvioFake(true) }).ejecutar(INPUT)).rejects.toBeInstanceOf(ProveedorLogisticoNoDisponible);
    expect(uow.creado).toBeNull();
  });

  it('carrito vacío → 422 antes de cotizar', async () => {
    const envio = new EnvioFake();
    await expect(checkout(new UowFake([]), { envio }).ejecutar(INPUT)).rejects.toBeInstanceOf(CarritoNoCheckouteable);
    expect(envio.llamadas).toBe(0);
  });
});

describe('IniciarCheckout v2 · Transferencia (A2)', () => {
  const TRANSFERENCIA: IniciarCheckoutInput = { ...INPUT, medioPago: 'bank_transfer' };

  it('crea la orden sin preferencia, devuelve los datos bancarios y avisa al comprador y al Backoffice', async () => {
    const uow = new UowFake([linea('j1', 2)]);
    const pagos = new PagosFake();
    const r = await checkout(uow, { pagos }).ejecutar(TRANSFERENCIA);
    expect(pagos.monto).toBeNull();
    expect(uow.creado?.medio_pago).toBe('bank_transfer');
    expect(r.init_point).toBeNull();
    expect(r.transferencia).toEqual({ ...BANCO, vigencia_horas: 48 });
    expect(uow.auditados).toEqual(['order_created_transfer']);
    expect(uow.correos).toEqual([
      { tipo: 'pedido_transferencia', destinatario: 'comprador@test.com' },
      { tipo: 'transferencia_a_verificar', destinatario: 'admin1@acalud.test' },
      { tipo: 'transferencia_a_verificar', destinatario: 'admin2@acalud.test' },
    ]);
  });

  it('sin CBU configurado → TransferenciaNoDisponible, antes de leer el carrito', async () => {
    const uow = new UowFake([linea('j1', 2)]);
    await expect(checkout(uow, { banco: null }).ejecutar(TRANSFERENCIA)).rejects.toBeInstanceOf(TransferenciaNoDisponible);
    expect(uow.creado).toBeNull();
  });
});

describe('IniciarCheckout v2 · Retiro en punto Acalud (V53)', () => {
  const RETIRO: IniciarCheckoutInput = { ...INPUT, modalidadEnvio: 'acalud_pickup', codigoPostal: null, domicilio: null, totalEsperado: 2000 };

  it('sin costo, sin domicilio y sin consultar al correo (aunque esté caído)', async () => {
    const uow = new UowFake([linea('j1', 2)]);
    const envio = new EnvioFake(true);
    await checkout(uow, { envio, puntoRetiro: 'Av. Siempre Viva 742, CABA' }).ejecutar(RETIRO);
    expect(envio.llamadas).toBe(0);
    expect(uow.creado).toMatchObject({ envio_modalidad: 'acalud_pickup', envio_costo: 0, monto_total: 2000, domicilio_snapshot: null });
  });

  it('sin ACALUD_PUNTO_RETIRO la modalidad no está disponible', async () => {
    const uow = new UowFake([linea('j1', 2)]);
    await expect(checkout(uow).ejecutar(RETIRO)).rejects.toBeInstanceOf(CarritoNoCheckouteable);
  });
});
