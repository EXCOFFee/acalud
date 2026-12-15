/** Puerto del outbox (CU-E05): el caso de uso no sabe de SQL ni de proveedores de email. */
export interface EmailContactoEncolado {
  tipo: 'contacto_recibido';
  destinatario: string;
  /** Correo del visitante: el email sale con Reply-To para contestarle directo (V140). */
  responderA?: string;
  payload: Record<string, unknown>;
}

export interface OutboxContactoPort {
  encolar(email: EmailContactoEncolado): Promise<void>;
}

export const OUTBOX_CONTACTO = Symbol('OUTBOX_CONTACTO');
