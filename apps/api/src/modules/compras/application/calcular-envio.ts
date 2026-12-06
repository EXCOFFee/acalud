import { CodigoPostalInvalido, ItemsEnvioNoDisponibles, ProveedorLogisticoNoDisponible } from '../domain/errores';
import { MENSAJE_CODIGO_POSTAL_INVALIDO, normalizarCodigoPostal } from '../domain/codigo-postal';
import type { EnvioRepository } from '../domain/ports/envio.repository';
import type { ModalidadEnvio } from '../domain/pedido';
import type { CotizacionEnvio, ModalidadCorreo, ShippingProvider } from '../domain/ports/shipping-provider.port';

export interface ItemEnvio {
  productoId: string;
  cantidad: number;
}

export interface OpcionEnvio {
  modalidad: ModalidadEnvio;
  nombreServicio: string;
  /** Costo total del envío (suma de todos los bultos). */
  costo: number;
  /** null en el retiro por el punto Acalud: se avisa por correo cuando está listo (V53). */
  plazoEstimadoDias: number | null;
  trackingDisponible: boolean;
  /** CU-11 A6: cantidad de bultos en que se fracciona el envío (1 = un solo paquete). */
  bultos: number;
  /** Solo en el retiro por el punto Acalud (V53): dónde se retira. */
  direccionRetiro?: string;
}

/** V48: si un juego no tiene `weight_grams` se asume el peso promedio de un juego de mesa. */
const PESO_PREDETERMINADO_GRAMOS = 500;
/** CU-11 A6: máximo por paquete del correo (25 kg); por encima se fracciona en varios bultos. */
export const PESO_MAXIMO_BULTO_GRAMOS = 25_000;
/** CU-11 A4 / RNF-05: tiempo máximo de espera al correo antes de informar que no está disponible. */
const TIMEOUT_MS = 2_500;
/** CU-11 RNF-05: caché breve por (código postal, bultos, peso por bulto en kg, volumen). */
const CACHE_TTL_MS = 60_000;

// El proveedor no devuelve una lista abierta de servicios: las dos modalidades del correo son un dominio
// cerrado, así que se cotiza cada una. El retiro en el punto Acalud (V49, V53) no pasa por el correo.
const MODALIDADES: ModalidadCorreo[] = ['home_delivery', 'branch_pickup'];
const NOMBRE_SERVICIO: Record<ModalidadCorreo, string> = {
  home_delivery: 'Envío a domicilio',
  branch_pickup: 'Retiro en sucursal',
};
// Plazo de entrega: dato de presentación, no lo devuelve el `ShippingProvider` fake.
const PLAZO_ESTIMADO_DIAS: Record<ModalidadCorreo, number> = {
  home_delivery: 5,
  branch_pickup: 2,
};

/** CU-11 A4: texto literal cuando el correo no responde. */
export const MENSAJE_CORREO_NO_DISPONIBLE =
  'En este momento no podemos cotizar el envío con el correo. Intentá nuevamente en unos segundos';

interface OpcionesCalculo {
  /** Para avisar al log técnico (A4, V48) sin que la aplicación conozca el logger. */
  advertir?: (mensaje: string) => void;
  timeoutMs?: number;
  ttlCacheMs?: number;
  ahora?: () => number;
  /** V53: dirección del punto Acalud (ACALUD_PUNTO_RETIRO). Sin ella no se ofrece el retiro. */
  puntoRetiro?: string | null;
}

/** V53: nombre del servicio de retiro sin costo. */
export const NOMBRE_RETIRO_ACALUD = 'Retiro en punto Acalud';

/**
 * CU-11 · Calcular costo de envío. Cotiza en tiempo real contra el `ShippingProvider` el conjunto
 * de los juegos a despachar desde el depósito único (RN-07), con peso y medidas leídos de la base
 * (RN-11.1). Sin autenticación y sin carrito persistido: el cliente manda los ítems tal como los
 * tiene en ese momento. Devuelve las dos modalidades ordenadas de menor a mayor costo.
 *
 * Simplificaciones documentadas: A2 (código postal sin cobertura) es inalcanzable hoy, porque ningún
 * adapter —MiCorreo fake ni tabla local— modela zonas sin cobertura: siempre cotizan.
 */
export class CalcularEnvio {
  private readonly cache = new Map<string, { vence: number; cotizacion: CotizacionEnvio }>();
  private readonly timeoutMs: number;
  private readonly ttlCacheMs: number;
  private readonly ahora: () => number;

  constructor(
    private readonly repo: EnvioRepository,
    private readonly shipping: ShippingProvider,
    private readonly opciones: OpcionesCalculo = {},
  ) {
    this.timeoutMs = opciones.timeoutMs ?? TIMEOUT_MS;
    this.ttlCacheMs = opciones.ttlCacheMs ?? CACHE_TTL_MS;
    this.ahora = opciones.ahora ?? Date.now;
  }

  async ejecutar(codigoPostal: string, items: ItemEnvio[]): Promise<OpcionEnvio[]> {
    const cp = normalizarCodigoPostal(codigoPostal);
    if (cp === null) throw new CodigoPostalInvalido(MENSAJE_CODIGO_POSTAL_INVALIDO);

    const datos = await this.repo.obtenerDatos([...new Set(items.map((i) => i.productoId))]);
    let peso = 0;
    let volumen: number | null = 0;
    for (const item of items) {
      const d = datos.get(item.productoId);
      if (d === undefined || !d.activo) throw new ItemsEnvioNoDisponibles(); // A3
      if (d.pesoGramos === null) {
        this.opciones.advertir?.(`CU-11: el producto ${item.productoId} no tiene weight_grams; se asumen ${PESO_PREDETERMINADO_GRAMOS} g`);
      }
      peso += (d.pesoGramos ?? PESO_PREDETERMINADO_GRAMOS) * item.cantidad;
      volumen =
        volumen !== null && d.largoCm !== null && d.anchoCm !== null && d.altoCm !== null
          ? volumen + d.largoCm * d.anchoCm * d.altoCm * item.cantidad
          : null; // sin medidas de algún juego no hay volumen consolidado: se cotiza por peso
    }

    // A6: por encima del máximo del correo se fracciona en varios bultos parejos.
    const bultos = Math.max(1, Math.ceil(peso / PESO_MAXIMO_BULTO_GRAMOS));
    const pesoPorBulto = Math.ceil(peso / bultos);
    const volumenPorBulto = volumen === null ? null : Math.ceil(volumen / bultos);

    const cotizaciones = await Promise.all(
      MODALIDADES.map((modalidad) => this.cotizarBulto(cp, modalidad, pesoPorBulto, volumenPorBulto)),
    );

    const correo: OpcionEnvio[] = MODALIDADES.map((modalidad, i) => ({
      modalidad,
      nombreServicio: NOMBRE_SERVICIO[modalidad],
      costo: Math.round(cotizaciones[i]!.monto * bultos * 100) / 100,
      plazoEstimadoDias: PLAZO_ESTIMADO_DIAS[modalidad],
      trackingDisponible: cotizaciones[i]!.origen === 'micorreo',
      bultos,
    }));
    const retiro = this.retiro();
    // El retiro va al final: la opción preseleccionada sigue siendo el correo más económico.
    return [...correo.sort((a, b) => a.costo - b.costo), ...(retiro ? [retiro] : [])];
  }

  /** V53: el retiro en el punto Acalud, si está configurado. Sin costo y sin plazo fijo. */
  retiro(): OpcionEnvio | null {
    const direccion = this.opciones.puntoRetiro?.trim();
    if (!direccion) return null;
    return {
      modalidad: 'acalud_pickup',
      nombreServicio: NOMBRE_RETIRO_ACALUD,
      costo: 0,
      plazoEstimadoDias: null,
      trackingDisponible: false,
      bultos: 1,
      direccionRetiro: direccion,
    };
  }

  /** Una cotización por bulto, con caché breve y tope de espera (A4, RNF-05). */
  private async cotizarBulto(
    cp: string,
    modalidad: ModalidadCorreo,
    pesoGramos: number,
    volumenCm3: number | null,
  ): Promise<CotizacionEnvio> {
    const clave = `${cp}|${modalidad}|${Math.ceil(pesoGramos / 1000)}|${volumenCm3 ?? '-'}`;
    const guardada = this.cache.get(clave);
    if (guardada !== undefined && guardada.vence > this.ahora()) return guardada.cotizacion;

    let temporizador: ReturnType<typeof setTimeout> | undefined;
    try {
      const cotizacion = await Promise.race([
        this.shipping.cotizar({ peso_gramos: pesoGramos, volumen_cm3: volumenCm3, codigo_postal: cp, modalidad }),
        new Promise<never>((_, rechazar) => {
          temporizador = setTimeout(() => rechazar(new Error('timeout del proveedor logístico')), this.timeoutMs);
        }),
      ]);
      this.cache.set(clave, { vence: this.ahora() + this.ttlCacheMs, cotizacion });
      return cotizacion;
    } catch (error) {
      this.opciones.advertir?.(`CU-11 A4: falló la cotización de envío (${error instanceof Error ? error.message : 'error'})`);
      throw new ProveedorLogisticoNoDisponible(MENSAJE_CORREO_NO_DISPONIBLE);
    } finally {
      if (temporizador !== undefined) clearTimeout(temporizador);
    }
  }
}
