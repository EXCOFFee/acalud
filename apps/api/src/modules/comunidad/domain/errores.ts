import { ErrorDeDominio } from '../../../shared/errors/problem-details';


/** CU-35: la reseña no existe. → 404. */
export class ResenaNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No se encontró la reseña.');
  }
}

/** CU-35 A5 / RN-35.1: texto literal del CU. → 409. */
export class AvalNoElegible extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El Aval Institucional solo puede otorgarse a reseñas publicadas provenientes de instituciones educativas verificadas (ludoteca B2B).');
  }
}

/** CU-35 A7: la acción no corresponde al estado vigente (otro administrador la moderó antes). → 409. */
export class ModeracionNoAplicable extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La reseña cambió de estado mientras la revisabas. Actualizamos la ficha.');
  }
}

/** CU-35 A6: motivo ausente o breve. → 422 con `errores`. */
export class MotivoModeracionInvalido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly mensaje: string) {
    super(mensaje);
  }
}

/** CU-07 A5 / V7: un reporte por usuario y reseña. → 409. */
export class ReporteDuplicado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Ya reportaste esta reseña. Un administrador la va a revisar.');
  }
}

/** CU-07 A5 / V40: el motivo "Otro" exige una descripción. → 422. */
export class MotivoReporteInvalido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/** CU-07: el juego no existe o no está activo. → 404. */
export class JuegoNoDisponible extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Este juego ya no se encuentra disponible en el catálogo');
  }
}

/** CU-15 A2 / RN-06 + V6: sin compra confirmada ni uso propio en la ludoteca. → 403. */
export class ResenaNoElegible extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/** CU-15 A4: la reseña propia fue ocultada en CU-35 y no puede volver a publicarse. → 409. */
export class ResenaModerada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/** CU-15 A6 / RN-06: ya hay una reseña propia para el juego (UNIQUE user_id, product_id). → 409. */
export class ResenaDuplicada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/** CU-15 A5: calificación, nivel, comentario o respaldo inválidos. → 422 con `errores`. */
export class DatosResenaInvalidos extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly errores: { campo: string; mensaje: string }[]) {
    super(errores[0]?.mensaje ?? 'Revisá los datos de la reseña.');
  }
}
