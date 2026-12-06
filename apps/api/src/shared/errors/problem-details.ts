/**
 * RFC 9457 — Problem Details for HTTP APIs (convención 2.4 §4).
 * Toda respuesta no-2xx de la API usa este formato, con `trace_id`.
 */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  trace_id?: string;
  /** Extensión (RFC 9457 §3.2): errores por campo de un formulario: índice (CU-25 A4/A5) o clave (CU-26 A3). */
  errores?: { campo: number | string | null; mensaje: string }[];
  /** Extensión (CU-10 A2): stock comercial y unidades ya en el carrito, para "ajustar al máximo". */
  stock?: { disponible: number; en_carrito: number };
  /** CU-12 A3: juegos que ya no tienen stock suficiente al confirmar la compra. */
  juegos?: { juego_id: string; nombre: string; disponible: number }[];
  /** CU-12 A7: importes recalculados por el servidor. */
  resumen?: { subtotal: number; descuento_total: number; envio_costo: number; total: number };
}

/**
 * Clases de error de dominio (ADR-002 §Modelo de errores).
 * La capa de infraestructura las traduce a ProblemDetails con el status HTTP correcto.
 */
export type ClaseError = 'VALIDATION' | 'BUSINESS_RULE' | 'INVARIANT';

/**
 * Jerarquía base de excepciones de dominio. `retryable` distingue fallas transient de
 * permanentes (política de retry de ADR-006). El dominio lanza estas excepciones; nunca
 * conoce HTTP ni el ORM.
 */
export abstract class ErrorDeDominio extends Error {
  abstract readonly clase: ClaseError;
  readonly retryable: boolean = false;

  protected constructor(mensaje: string) {
    super(mensaje);
    this.name = new.target.name;
  }
}
