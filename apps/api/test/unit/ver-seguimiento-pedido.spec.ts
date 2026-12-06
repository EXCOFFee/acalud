import { describe, expect, it } from 'vitest';
import { VerSeguimientoPedido } from '../../src/modules/compras/application/ver-seguimiento-pedido';
import { OrdenNoEncontrada } from '../../src/modules/compras/domain/errores';
import type {
  EventoTrackingCacheado,
  HitoAuditado,
  NuevoEventoTracking,
  OrdenParaTracking,
  TrackingRepository,
} from '../../src/modules/compras/domain/ports/tracking.repository';
import type { ResultadoTracking, ShippingProvider } from '../../src/modules/compras/domain/ports/shipping-provider.port';

class TrackingRepositoryFake implements TrackingRepository {
  orden: OrdenParaTracking | null = null;
  hitos: HitoAuditado[] = [];
  cache: EventoTrackingCacheado[] = [];
  reemplazados: NuevoEventoTracking[] | null = null;

  async buscarOrdenPropia(): Promise<OrdenParaTracking | null> {
    return this.orden;
  }
  async hitosAuditados(): Promise<HitoAuditado[]> {
    return this.hitos;
  }
  async obtenerEventosCacheados(): Promise<EventoTrackingCacheado[]> {
    return this.cache;
  }
  async reemplazarEventos(_ordenId: string, eventos: NuevoEventoTracking[]): Promise<void> {
    this.reemplazados = eventos;
  }
}

class ShippingProviderFake implements ShippingProvider {
  resultado: ResultadoTracking | null = null;
  error: Error | null = null;
  demoraMs = 0;
  consultas = 0;

  async cotizar(): Promise<never> {
    throw new Error('no usado en este test');
  }
  async consultarTracking(): Promise<ResultadoTracking> {
    this.consultas++;
    if (this.demoraMs > 0) await new Promise((r) => setTimeout(r, this.demoraMs));
    if (this.error) throw this.error;
    return this.resultado!;
  }
}

const ORDEN_BASE: OrdenParaTracking = {
  id: 'orden-1',
  numero: 'ACA-1',
  estado: 'shipped',
  modalidad: 'home_delivery',
  trackingCode: 'CA123AR',
  domicilio: { calle: 'Calle Falsa', numero: '123', localidad: 'CABA', provincia: 'Buenos Aires', codigoPostal: '1425' },
  creadaEn: new Date('2026-01-01T10:00:00Z'),
  actualizadaEn: new Date('2026-01-03T10:00:00Z'),
};

const RESULTADO_BASE: ResultadoTracking = {
  estadoActual: 'in_transit',
  eventos: [
    { fecha: '2026-01-01T00:00:00Z', estado: 'admitted', ubicacion: 'CABA', descripcion: 'Admitida' },
    { fecha: '2026-01-02T00:00:00Z', estado: 'in_transit', ubicacion: 'Rosario', descripcion: 'En tránsito' },
  ],
  fechaEstimadaEntrega: '2026-01-05T00:00:00Z',
  direccionEntrega: null,
  ultimaActualizacion: '2026-01-02T00:00:00Z',
};

function armar(orden: Partial<OrdenParaTracking> | null, opciones: { timeoutMs?: number } = {}) {
  const repo = new TrackingRepositoryFake();
  repo.orden = orden === null ? null : { ...ORDEN_BASE, ...orden };
  const provider = new ShippingProviderFake();
  provider.resultado = RESULTADO_BASE;
  const caso = new VerSeguimientoPedido(repo, provider, { direccion: 'Av. Corrientes 1234, CABA', horario: 'Lun a Vie 9 a 17' }, opciones.timeoutMs ?? 2000);
  return { repo, provider, caso };
}

describe('VerSeguimientoPedido (CU-14)', () => {
  it('RN-14.1 / A1: orden ajena o inexistente → OrdenNoEncontrada', async () => {
    const { caso } = armar(null);
    await expect(caso.ejecutar('u', 'o')).rejects.toBeInstanceOf(OrdenNoEncontrada);
  });

  it('flujo principal: despachada → eventos del correo en orden inverso, cacheados, con despacho y fecha estimada', async () => {
    const { caso, repo } = armar({});
    const r = await caso.ejecutar('u', 'o');
    expect(r.movimientos).toMatchObject({ estado: 'ok', estado_actual: 'in_transit', desde_cache: false, fecha_estimada_entrega: '2026-01-05T00:00:00Z' });
    expect(r.movimientos.eventos.map((e) => e.estado)).toEqual(['in_transit', 'admitted']);
    expect(r.despacho).toMatchObject({ operador: 'Correo Argentino', tracking_code: 'CA123AR', direccion_destino: 'Calle Falsa 123, CABA, Buenos Aires (CP 1425)' });
    expect(r.despacho?.enlace_oficial).toMatch(/^https:\/\//);
    expect(repo.reemplazados).toHaveLength(2);
  });

  it('bloque 1: los hitos llevan la fecha de auditoría; los que faltan quedan en null', async () => {
    const { caso, repo } = armar({});
    repo.hitos = [
      { accion: 'order_transfer_approved', fecha: new Date('2026-01-01T12:00:00Z') },
      { accion: 'order_shipped', fecha: new Date('2026-01-02T12:00:00Z') },
    ];
    const r = await caso.ejecutar('u', 'o');
    expect(r.hitos).toEqual([
      { clave: 'creado', fecha: '2026-01-01T10:00:00.000Z' },
      { clave: 'pagado', fecha: '2026-01-01T12:00:00.000Z' },
      { clave: 'preparacion', fecha: null },
      { clave: 'despachado', fecha: '2026-01-02T12:00:00.000Z' },
      { clave: 'entregado', fecha: null },
    ]);
  });

  it('RNF-05: con caché vigente no vuelve a consultar al correo', async () => {
    const { caso, repo, provider } = armar({});
    repo.cache = [{ estado: 'in_transit', ubicacion: 'CABA', descripcion: 'x', fecha: new Date(), fetchedAt: new Date() }];
    const r = await caso.ejecutar('u', 'o');
    expect(provider.consultas).toBe(0);
    expect(r.movimientos.desde_cache).toBe(true);
  });

  it('A2: pending / paid / preparing no consultan al correo y muestran el mensaje del estado', async () => {
    const esperados: Record<string, string> = {
      pending: 'Aguardando confirmación de pago para iniciar la preparación.',
      paid: 'Pago confirmado. Tu pedido pasará a preparación a la brevedad.',
      preparing: 'Estamos armando tu paquete en nuestro depósito. En cuanto salga te enviaremos tu código de seguimiento.',
    };
    for (const [estado, mensaje] of Object.entries(esperados)) {
      const { caso, provider } = armar({ estado: estado as never, trackingCode: null });
      const r = await caso.ejecutar('u', 'o');
      expect(r.mensaje).toBe(mensaje);
      expect(r.movimientos.estado).toBe('no_aplica');
      expect(provider.consultas).toBe(0);
    }
  });

  it('A3: retiro en el punto Acalud → dirección, horario y código de orden, sin correo', async () => {
    const { caso, provider } = armar({ modalidad: 'acalud_pickup', estado: 'preparing', trackingCode: null });
    const r = await caso.ejecutar('u', 'o');
    expect(r.retiro).toEqual({ direccion: 'Av. Corrientes 1234, CABA', horario: 'Lun a Vie 9 a 17', codigo_orden: 'ACA-1' });
    expect(r.despacho).toBeNull();
    expect(provider.consultas).toBe(0);
  });

  it('A4: cancelada → fecha de cancelación de la auditoría, sin correo', async () => {
    const { caso, repo, provider } = armar({ estado: 'cancelled', trackingCode: null });
    repo.hitos = [{ accion: 'order_cancelled', fecha: new Date('2026-01-02T08:00:00Z') }];
    const r = await caso.ejecutar('u', 'o');
    expect(r.cancelado_en).toBe('2026-01-02T08:00:00.000Z');
    expect(provider.consultas).toBe(0);
  });

  it('A4: cancelada sin registro de auditoría → usa la fecha de última actualización', async () => {
    const { caso } = armar({ estado: 'cancelled', trackingCode: null });
    expect((await caso.ejecutar('u', 'o')).cancelado_en).toBe('2026-01-03T10:00:00.000Z');
  });

  it('A5: el correo todavía no publicó movimientos → sin_eventos con el mensaje del CU', async () => {
    const { caso, provider } = armar({});
    provider.resultado = { ...RESULTADO_BASE, eventos: [] };
    const r = await caso.ejecutar('u', 'o');
    expect(r.movimientos.estado).toBe('sin_eventos');
    expect(r.mensaje).toBe('Tu pedido ya fue despachado (código CA123AR). El correo puede demorar algunas horas en publicar el primer escaneo.');
  });

  it('A5 / RN-14.4: el correo falla y no hay caché → no se rompe: sigue el estado interno y el código', async () => {
    const { caso, provider } = armar({});
    provider.error = new Error('caído');
    const r = await caso.ejecutar('u', 'o');
    expect(r.movimientos.estado).toBe('no_disponible');
    expect(r.despacho?.tracking_code).toBe('CA123AR');
    expect(r.estado).toBe('shipped');
  });

  it('A5: el correo falla con caché vencida → último estado conocido', async () => {
    const { caso, repo, provider } = armar({});
    provider.error = new Error('caído');
    repo.cache = [{ estado: 'in_transit', ubicacion: 'CABA', descripcion: 'último', fecha: new Date('2026-01-01'), fetchedAt: new Date(Date.now() - 3600_000) }];
    const r = await caso.ejecutar('u', 'o');
    expect(r.movimientos).toMatchObject({ estado: 'ok', desde_cache: true });
    expect(r.movimientos.eventos[0]?.descripcion).toBe('último');
  });

  it('RNF-05: un correo que no responde dentro del tope se trata como falla', async () => {
    const { caso, provider } = armar({}, { timeoutMs: 20 });
    provider.demoraMs = 200;
    const r = await caso.ejecutar('u', 'o');
    expect(r.movimientos.estado).toBe('no_disponible');
  });

  it('poscondición: la entrega informada por el correo NO cambia el estado de la orden (solo lectura)', async () => {
    const { caso, provider } = armar({});
    provider.resultado = { ...RESULTADO_BASE, estadoActual: 'delivered' };
    const r = await caso.ejecutar('u', 'o');
    expect(r.estado).toBe('shipped');
    expect(r.movimientos.estado_actual).toBe('delivered');
  });
});
