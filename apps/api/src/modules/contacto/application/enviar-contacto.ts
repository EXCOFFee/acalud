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
      // V140: «Responder» en el cliente de correo le contesta al visitante, no a Acalud.
      responderA: r.datos.correo,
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

/**
 * V140 · Sin CONTACTO_DESTINO los mensajes van al remitente de la app, que suele ser una casilla
 * `no-reply` que nadie lee. Devuelve el aviso para dejarlo en el log al arrancar (o null si está bien).
 */
export function avisoDestinoContacto(env: NodeJS.ProcessEnv): string | null {
  if (env.CONTACTO_DESTINO?.trim()) return null;
  const destino = destinoContacto(env);
  const noLeida = /^(no-?reply|noreply)@/i.test(destino) ? ' (parece una casilla que nadie lee)' : '';
  return `CONTACTO_DESTINO no está configurada: los mensajes del formulario de contacto van a ${destino}${noLeida}. Cargala en el entorno con la casilla que los atiende.`;
}
