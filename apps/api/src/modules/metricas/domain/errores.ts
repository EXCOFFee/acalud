import { MENSAJE_METRICAS_NO_DISPONIBLES, MENSAJE_RANGO_INVALIDO } from './metricas';

/** A5: desde posterior a hasta. */
export class RangoDeFechasInvalido extends Error {
  constructor() {
    super(MENSAJE_RANGO_INVALIDO);
  }
}

/** A6: timeout o error de base de datos al consolidar. */
export class MetricasNoDisponibles extends Error {
  constructor(readonly causa?: unknown) {
    super(MENSAJE_METRICAS_NO_DISPONIBLES);
  }
}
