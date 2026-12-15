import { esBot, MOTIVOS_CONTACTO, validarContacto, type ErrorCampo } from '../domain/contacto';
import type { OutboxContactoPort } from '../domain/ports/outbox.port';

export class DatosContactoInvalidos extends Error {
  constructor(readonly errores: ErrorCampo[]) {
    super('Revisá los datos del formulario.');
  }
}

/**
 * V136 · Recibe el formulario de contacto y lo deja en el outbox para Acalud. No se guarda en otra
 * tabla: la fila del outbox es el registro del mensaje. Un bot recibe la misma respuesta que una
 * persona, pero su mensaje no se encola.
 */
export class EnviarContacto {
  constructor(
    private readonly outbox: OutboxContactoPort,
    private readonly destino: string,
  ) {}

  async ejecutar(cuerpo: Record<string, unknown>): Promise<void> {
    if (esBot(cuerpo)) return;
    const r = validarContacto(cuerpo);
    if (!r.ok) throw new DatosContactoInvalidos(r.errores);
    await this.outbox.encolar({
      tipo: 'contacto_recibido',
      destinatario: this.destino,
      payload: { ...r.datos, motivo: MOTIVOS_CONTACTO[r.datos.motivo] },
    });
  }
}

/** Casilla de Acalud que recibe los mensajes. `.test` es un dominio reservado: en local no sale nada (V119). */
export function destinoContacto(env: NodeJS.ProcessEnv): string {
  const valor = env.CONTACTO_DESTINO?.trim() || env.EMAIL_FROM?.trim() || env.EMAIL_SMTP_USER?.trim() || 'contacto@acalud.test';
  // EMAIL_FROM suele venir como "Acalud <no-reply@...>": para el destinatario alcanza con la dirección.
  return /<([^<>\s]+@[^<>\s]+)>/.exec(valor)?.[1] ?? valor;
}
