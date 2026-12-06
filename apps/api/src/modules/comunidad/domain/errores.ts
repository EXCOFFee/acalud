import { ErrorDeDominio } from '../../../shared/errors/problem-details';

/** CU-20 A2/A3/A1: la encuesta administrada no existe. → 404. */
export class EncuestaAdminNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Encuesta no encontrada');
  }
}

/**
 * Decisión D4 (2026-11-16): una encuesta con al menos un voto no se edita ni vuelve a borrador.
 * Editar reemplaza las opciones y los votos se borrarían en cascada. → 409.
 */
export class EncuestaConVotos extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La encuesta ya recibió votos: no puede editarse ni volver a borrador. Podés finalizarla');
  }
}

/** D2: solo se finaliza una encuesta activa (un borrador nunca se publicó). → 409. */
export class EncuestaNoFinalizable extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo se puede finalizar una encuesta activa');
  }
}

/** D3: una encuesta finalizada es definitiva — no se reabre ni se edita. → 409. */
export class EncuestaFinalizada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La encuesta está finalizada: sus resultados son definitivos y no puede modificarse');
  }
}

/** CU-20 A3.4: solo se eliminan encuestas que no están activas. → 409. */
export class EncuestaActivaNoEliminable extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Las encuestas activas no pueden eliminarse. Desactivala o finalizala primero');
  }
}

/** CU-20 A2.2/A2.3 / RN-005: las encuestas activas no pueden editarse. → 409. */
export class EncuestaActivaNoEditable extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Las encuestas activas no pueden editarse. Desactivá la encuesta primero');
  }
}

/** CU-20 p9 / RN-008: el nivel educativo objetivo (si se indica) no existe en `levels`. → 422. */
export class NivelEducativoInvalido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('El nivel educativo seleccionado no es válido');
  }
}

/** CU-16 A2: la encuesta no existe o está en `draft` (no publicada, no visible). → 404. */
export class EncuestaNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La encuesta que buscás no está disponible');
  }
}

/** CU-14 A1: el usuario ya participó en esta encuesta (UNIQUE poll_id+user_id). → 409. */
export class EncuestaYaVotada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Ya has votado en esta encuesta');
  }
}

/** La opción enviada no pertenece a esta encuesta. → 422. */
export class OpcionInvalida extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('La opción seleccionada no pertenece a esta encuesta');
  }
}

/** CU-15 p9 / A8: la materia seleccionada (si se indica) no existe en `subjects`. → 422. */
export class MateriaInvalida extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('La materia seleccionada no es válida');
  }
}

/**
 * CU-15 A3 / RN-006: mismo usuario + mismo título dentro de las últimas 24 h (D-51: heurística
 * simple, el CU no precisa algoritmo de similitud ni ventana temporal). → 409.
 */
export class PropuestaDuplicada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Ya enviaste una propuesta similar recientemente. Revisá tus propuestas enviadas');
  }
}

/** CU-21 A4: la propuesta administrada no existe. → 404. */
export class PropuestaNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La propuesta que buscás no está disponible');
  }
}

/** CU-21 RN-008: una propuesta aprobada o rechazada no puede volver a `pending`. → 409. */
export class TransicionEstadoInvalida extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Una propuesta aprobada o rechazada no puede volver a pendiente');
  }
}

/** CU-21 A3: mismo estado y mismo feedback — no hay nada que guardar. → 409. */
export class RevisionSinCambios extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No se detectaron cambios. Seleccioná un estado diferente o agregá feedback');
  }
}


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
