import type { Pool } from 'pg';
import { renderizar } from '../../../../platform/outbox/plantillas';
import type { EmailContactoEncolado, OutboxContactoPort } from '../../domain/ports/outbox.port';

/** Guarda el email ya renderizado, igual que el outbox de Identidad: la fila queda completa e inmutable. */
export class OutboxContactoRepositoryPg implements OutboxContactoPort {
  constructor(private readonly db: Pool) {}

  async encolar(email: EmailContactoEncolado): Promise<void> {
    const plantilla = renderizar(email.tipo, email.payload);
    if (plantilla === null) throw new Error(`tipo de email sin plantilla: ${email.tipo}`);
    await this.db.query(
      `INSERT INTO outbox_emails (template, recipient, subject, body, reply_to) VALUES ($1, $2, $3, $4, $5)`,
      [email.tipo, email.destinatario, plantilla.asunto, plantilla.html, email.responderA ?? null],
    );
  }
}
