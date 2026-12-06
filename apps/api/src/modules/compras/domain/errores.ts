import { ErrorDeDominio } from '../../../shared/errors/problem-details';

/** El juego no existe, no está publicado o fue eliminado: no se puede poner en el carrito. → 404. */
export class JuegoNoDisponible extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El juego no está disponible');
  }
}

/** El carrito está vacío o alguna línea no está disponible (stock/publicación). → 422 (CU-012). */
export class CarritoNoCheckouteable extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(mensaje = 'El carrito está vacío o tiene líneas sin stock') {
    super(mensaje);
  }
}

/** Juego que no se puede comprar al confirmar (CU-12 A3), con lo que queda disponible. */
export interface JuegoSinStock {
  juego_id: string;
  nombre: string;
  disponible: number;
}

/**
 * CU-12 A3: al confirmar, algún juego se agotó o fue desactivado (condición de carrera). Rollback
 * completo. → 409 `urn:acalud:problema:checkout-sin-stock`, con `juegos` para nombrarlos.
 */
export class StockAlConfirmar extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly juegos: JuegoSinStock[]) {
    super(
      juegos.length === 1
        ? `'${juegos[0]!.nombre}' ya no tiene stock suficiente. Ajustá tu carrito para continuar.`
        : `Estos juegos ya no tienen stock suficiente: ${juegos.map((j) => `'${j.nombre}'`).join(', ')}. Ajustá tu carrito para continuar.`,
    );
  }
}

/** Importes de la compra recalculados por el servidor (CU-12 paso 3, Paso 3 del checkout). */
export interface ResumenImportes {
  subtotal: number;
  descuento_total: number;
  envio_costo: number;
  total: number;
}

/**
 * CU-12 A7: entre la carga del resumen y la confirmación cambió un precio o el costo de envío.
 * No se crea la orden. → 409 `urn:acalud:problema:importes-actualizados`, con el `resumen` nuevo.
 */
export class ImportesActualizados extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly resumen: ResumenImportes) {
    super('Los importes de tu compra cambiaron. Revisá el resumen actualizado y confirmá de nuevo.');
  }
}

/** CU-12 A2 (V50): la transferencia no se ofrece si Acalud no cargó su CBU. → 422. */
export class TransferenciaNoDisponible extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('El pago por transferencia no está disponible en este momento. Elegí Mercado Pago.');
  }
}

/**
 * CU-12 A2 / CU-13 A3 (V51): el comprobante solo se adjunta a una orden propia por transferencia
 * que sigue pendiente de pago. → 409.
 */
export class ComprobanteNoAdmitido extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo podés adjuntar el comprobante a un pedido por transferencia que esté pendiente de pago.');
  }
}

/** CU-12 A8 / RNF-02: comprobante vacío, de más de 5 MB o que no es un PDF, JPG o PNG real. → 422. */
export class ComprobanteInvalido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/** El adaptador de pago no está disponible (sin fallback por diseño, ADR-006). → 503. */
export class PagoIndisponible extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  readonly retryable = true;
  constructor() {
    super('El medio de pago no está disponible en este momento');
  }
}

/** Señal interna (CU-012 E2): alguna línea no tenía stock al aprobar → rollback total. */
export class StockInsuficiente extends ErrorDeDominio {
  readonly clase = 'INVARIANT' as const;
  constructor() {
    super('Stock insuficiente al aprobar el pago');
  }
}

/** La orden solicitada no existe o no pertenece al usuario. → 404. */
export class OrdenNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No tenés permisos para visualizar esta compra.');
  }
}

/** CU-13 A5: rango de fechas invertido. → 422. */
export class RangoDeFechasInvalido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super("La fecha 'desde' no puede ser posterior a la fecha 'hasta'.");
  }
}

/** CU-13 A1: la orden no tiene código de tracking asignado todavía. → 409. */
export class PedidoSinTracking extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El código de seguimiento aún no está disponible para este pedido');
  }
}

/** CU-13 A4 / RN-001: el seguimiento solo está disponible para pedidos "shipped" o "delivered". → 409. */
export class PedidoNoDespachado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Este pedido aún no ha sido despachado');
  }
}

/**
 * CU-13 A2/A3: el proveedor logístico no respondió o rechazó la consulta, y no hay ningún
 * estado cacheado al que recurrir (RNF-007 agota esa salida antes de llegar acá). → 503.
 * Reutilizada por CU-11 A2 (falla al cotizar envío): mismo proveedor, misma falla de origen.
 */
export class ProveedorLogisticoNoDisponible extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  readonly retryable = true;
  constructor(mensaje = 'El servicio de seguimiento no está disponible temporalmente') {
    super(mensaje);
  }
}

/**
 * CU-32 A7 / RN-32.1: la acción no corresponde al estado vigente (otro administrador la cambió
 * instantes antes, o se intentó saltar un paso). → 409 con el estado actual.
 */
export class TransicionDeOrdenInvalida extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly estadoActual: string) {
    super(`La acción no corresponde al estado actual de la orden (${ETIQUETA_ESTADO[estadoActual] ?? estadoActual}). Actualizamos la ficha.`);
  }
}

/** CU-32 paso 7 / A4 / A6: datos inválidos (tracking, motivo). → 422 con `errores` por campo. */
export class DatosDeOrdenInvalidos extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly errores: { campo: string; mensaje: string }[]) {
    super(errores[0]?.mensaje ?? 'Revisá los datos ingresados.');
  }
}

/** CU-32 paso 5: la orden no es por transferencia o no tiene comprobante adjunto. → 404. */
export class OrdenSinComprobante extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La orden no tiene un comprobante de transferencia adjunto.');
  }
}

const ETIQUETA_ESTADO: Record<string, string> = {
  pending: 'pendiente de pago',
  under_review: 'en revisión',
  paid: 'pagada',
  preparing: 'en preparación',
  shipped: 'despachada',
  delivered: 'entregada',
  cancelled: 'cancelada',
};

/**
 * CU-10 A3: el juego se agotó, fue desactivado (CU-30) o su editorial está inactiva (V42).
 * → 409 `urn:acalud:problema:sin-stock`, con el texto literal del CU.
 */
export class ProductoSinStock extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly titulo: string) {
    super(`Lo sentimos, '${titulo}' se quedó sin stock en este momento`);
  }
}

/**
 * CU-10 A2: la cantidad acumulada supera el stock comercial. → 409
 * `urn:acalud:problema:stock-insuficiente`, con `stock` para ofrecer "ajustar al máximo".
 */
export class StockInsuficienteCarrito extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(
    readonly titulo: string,
    readonly disponible: number,
    readonly enCarrito: number,
  ) {
    super(
      `Solo contamos con ${disponible} unidad(es) disponibles para compra online de '${titulo}' (ya tenés ${enCarrito} en tu carrito).`,
    );
  }
}

/** CU-11 A1: código postal con formato inválido. → 422. */
export class CodigoPostalInvalido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/** CU-11 A3: algún juego del envío no existe o fue desactivado; hay que actualizar el carrito. → 422. */
export class ItemsEnvioNoDisponibles extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('Algún juego de tu carrito ya no está disponible. Actualizá el carrito antes de calcular el envío.');
  }
}
