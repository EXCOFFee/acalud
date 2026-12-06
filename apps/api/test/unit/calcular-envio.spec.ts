import { describe, expect, it, vi } from 'vitest';
import { CalcularEnvio, MENSAJE_CORREO_NO_DISPONIBLE } from '../../src/modules/compras/application/calcular-envio';
import { normalizarCodigoPostal } from '../../src/modules/compras/domain/codigo-postal';
import { CodigoPostalInvalido, ItemsEnvioNoDisponibles, ProveedorLogisticoNoDisponible } from '../../src/modules/compras/domain/errores';
import type { DatosEnvioProducto, EnvioRepository } from '../../src/modules/compras/domain/ports/envio.repository';
import type { CotizarInput, ShippingProvider } from '../../src/modules/compras/domain/ports/shipping-provider.port';

const producto = (over: Partial<DatosEnvioProducto> = {}): DatosEnvioProducto => ({
  activo: true,
  pesoGramos: 1000,
  largoCm: 20,
  anchoCm: 10,
  altoCm: 5,
  ...over,
});

const repo = (datos: Record<string, DatosEnvioProducto>): EnvioRepository => ({
  obtenerDatos: async (ids) => new Map(ids.filter((id) => id in datos).map((id) => [id, datos[id]!])),
});

class Proveedor implements ShippingProvider {
  llamadas: CotizarInput[] = [];
  constructor(private readonly demoraMs = 0, private readonly falla = false) {}
  async cotizar(input: CotizarInput) {
    this.llamadas.push(input);
    if (this.demoraMs > 0) await new Promise((r) => setTimeout(r, this.demoraMs));
    if (this.falla) throw new Error('caído');
    return { monto: 1000 + Math.ceil(input.peso_gramos / 1000) * 100, origen: 'local_fallback' as const };
  }
  async consultarTracking(): Promise<never> {
    throw new Error('no usado');
  }
}

describe('CU-11 · código postal (V47)', () => {
  it('acepta 4 dígitos, letra + 4 dígitos y CPA de 8, en cualquier mayúscula, y devuelve los 4 dígitos', () => {
    expect(normalizarCodigoPostal('1856')).toBe('1856');
    expect(normalizarCodigoPostal('C1425')).toBe('1425');
    expect(normalizarCodigoPostal('b1856abc')).toBe('1856');
    expect(normalizarCodigoPostal(' 1856 ')).toBe('1856');
  });

  it('rechaza vacío, cortos, largos y mezclas mal formadas', () => {
    for (const cp of ['', '185', '18567', 'ABCD', 'C142', 'B1856AB', '1856ABC', 'BB1856ABC', '18 56']) {
      expect(normalizarCodigoPostal(cp)).toBeNull();
    }
  });
});

describe('CU-11 · CalcularEnvio', () => {
  it('suma el peso de todos los ítems, cotiza ambas modalidades y ordena por costo', async () => {
    const p = new Proveedor();
    const r = await new CalcularEnvio(repo({ a: producto(), b: producto({ pesoGramos: 2000 }) }), p).ejecutar('1856', [
      { productoId: 'a', cantidad: 2 },
      { productoId: 'b', cantidad: 1 },
    ]);
    expect(p.llamadas.every((l) => l.peso_gramos === 4000 && l.codigo_postal === '1856')).toBe(true);
    expect(r.map((o) => o.bultos)).toEqual([1, 1]);
    expect(r[0]!.costo).toBeLessThanOrEqual(r[1]!.costo);
  });

  it('consolida el volumen; si a algún juego le faltan medidas, cotiza solo por peso', async () => {
    const p = new Proveedor();
    await new CalcularEnvio(repo({ a: producto() }), p).ejecutar('1856', [{ productoId: 'a', cantidad: 3 }]);
    expect(p.llamadas[0]!.volumen_cm3).toBe(3 * 20 * 10 * 5);
    const q = new Proveedor();
    await new CalcularEnvio(repo({ a: producto(), b: producto({ largoCm: null }) }), q).ejecutar('1856', [
      { productoId: 'a', cantidad: 1 },
      { productoId: 'b', cantidad: 1 },
    ]);
    expect(q.llamadas[0]!.volumen_cm3).toBeNull();
  });

  it('V48: sin peso cargado asume 500 g y deja una advertencia en el log', async () => {
    const advertir = vi.fn();
    const p = new Proveedor();
    await new CalcularEnvio(repo({ a: producto({ pesoGramos: null }) }), p, { advertir }).ejecutar('1856', [{ productoId: 'a', cantidad: 2 }]);
    expect(p.llamadas[0]!.peso_gramos).toBe(1000);
    expect(advertir).toHaveBeenCalledOnce();
  });

  it('A6: por encima de 25 kg fracciona en bultos parejos y suma el costo de cada uno', async () => {
    const p = new Proveedor();
    const r = await new CalcularEnvio(repo({ a: producto({ pesoGramos: 10_000 }) }), p).ejecutar('1856', [{ productoId: 'a', cantidad: 6 }]); // 60 kg
    expect(r[0]!.bultos).toBe(3); // 60 kg ÷ 25 kg → 3 bultos de 20 kg
    expect(p.llamadas.every((l) => l.peso_gramos === 20_000)).toBe(true);
    expect(r[0]!.costo).toBe(3 * (1000 + 20 * 100));
    const justo = await new CalcularEnvio(repo({ a: producto({ pesoGramos: 25_000 }) }), new Proveedor()).ejecutar('1856', [{ productoId: 'a', cantidad: 1 }]);
    expect(justo[0]!.bultos).toBe(1); // 25 kg exactos entran en un bulto
  });

  it('A1 / A3: código postal inválido y juegos inexistentes o inactivos se rechazan sin llamar al correo', async () => {
    const p = new Proveedor();
    const calc = new CalcularEnvio(repo({ a: producto(), b: producto({ activo: false }) }), p);
    await expect(calc.ejecutar('18', [{ productoId: 'a', cantidad: 1 }])).rejects.toBeInstanceOf(CodigoPostalInvalido);
    await expect(calc.ejecutar('1856', [{ productoId: 'b', cantidad: 1 }])).rejects.toBeInstanceOf(ItemsEnvioNoDisponibles);
    await expect(calc.ejecutar('1856', [{ productoId: 'zzz', cantidad: 1 }])).rejects.toBeInstanceOf(ItemsEnvioNoDisponibles);
    expect(p.llamadas).toHaveLength(0);
  });

  it('A4: si el correo falla o tarda más del tope, informa con el texto del CU y deja el incidente en el log', async () => {
    const advertir = vi.fn();
    const item = [{ productoId: 'a', cantidad: 1 }];
    await expect(new CalcularEnvio(repo({ a: producto() }), new Proveedor(0, true), { advertir }).ejecutar('1856', item)).rejects.toThrow(MENSAJE_CORREO_NO_DISPONIBLE);
    await expect(new CalcularEnvio(repo({ a: producto() }), new Proveedor(80), { timeoutMs: 10 }).ejecutar('1856', item)).rejects.toBeInstanceOf(ProveedorLogisticoNoDisponible);
    expect(advertir).toHaveBeenCalled();
  });

  it('RNF-05: la misma cotización se reutiliza dentro del tiempo de caché y se vuelve a pedir al vencer', async () => {
    let t = 0;
    const p = new Proveedor();
    const calc = new CalcularEnvio(repo({ a: producto() }), p, { ahora: () => t, ttlCacheMs: 1000 });
    const item = [{ productoId: 'a', cantidad: 1 }];
    await calc.ejecutar('1856', item);
    await calc.ejecutar('1856', item);
    expect(p.llamadas).toHaveLength(2); // 2 modalidades, una sola vez cada una
    t = 2000;
    await calc.ejecutar('1856', item);
    expect(p.llamadas).toHaveLength(4);
    await calc.ejecutar('1900', item); // otro código postal no comparte caché
    expect(p.llamadas).toHaveLength(6);
  });
});

describe('CU-12 · Retiro en punto Acalud (V53)', () => {
  it('con ACALUD_PUNTO_RETIRO se agrega al final, sin costo, sin plazo fijo y con la dirección', async () => {
    const r = await new CalcularEnvio(repo({ a: producto() }), new Proveedor(), { puntoRetiro: ' Av. Corrientes 1234, CABA ' }).ejecutar('1856', [
      { productoId: 'a', cantidad: 1 },
    ]);
    expect(r).toHaveLength(3);
    expect(r.at(-1)).toEqual({
      modalidad: 'acalud_pickup',
      nombreServicio: 'Retiro en punto Acalud',
      costo: 0,
      plazoEstimadoDias: null,
      trackingDisponible: false,
      bultos: 1,
      direccionRetiro: 'Av. Corrientes 1234, CABA',
    });
  });

  it('sin la variable (o vacía) no se ofrece', async () => {
    for (const puntoRetiro of [null, '   ']) {
      const r = await new CalcularEnvio(repo({ a: producto() }), new Proveedor(), { puntoRetiro }).ejecutar('1856', [{ productoId: 'a', cantidad: 1 }]);
      expect(r.some((o) => o.modalidad === 'acalud_pickup')).toBe(false);
    }
  });
});
