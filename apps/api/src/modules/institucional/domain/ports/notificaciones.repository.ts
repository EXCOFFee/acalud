/** Notificación por dashboard (RN de cada CU del BC; el email va por el outbox). */
export interface NotificacionesInstitucional {
  crear(notificacion: {
    destinatarioId: string;
    tipo: string;
    titulo: string;
    mensaje: string;
    entidadTipo: string;
    entidadId: string;
  }): Promise<void>;
}

/** Cola de emails del BC (CU-26 RN-008 / A9: el envío no puede bloquear la asignación). */
export interface OutboxInstitucional {
  encolar(email: {
    tipo: string;
    destinatario: string;
    payload: Record<string, unknown>;
  }): Promise<void>;
}
