import {
  MAX_FALLOS_CONTRASENA_CAMBIO_CORREO,
  MENSAJE_SOLICITUD_ENVIADA,
  VENTANA_FALLOS_CAMBIO_CORREO_MS,
  VIGENCIA_TOKEN_CAMBIO_CORREO_MS,
  validarCambioCorreo,
} from '../domain/cambio-correo';
import { normalizarEmail } from '../domain/email';
import {
  ContrasenaIncorrecta,
  DatosCambioCorreoInvalidos,
  DemasiadosIntentosCambioCorreo,
  EmailYaRegistrado,
} from '../domain/errores';
import type { GeneradorTokenOpaco, HasherContrasena, Reloj } from '../domain/ports/servicios';
import type { ReposTransaccionales, UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';

export interface SolicitarCambioEmailInput {
  cuentaId: string;
  nuevoEmail: string;
  confirmacion: string;
  contrasena: string;
  ip?: string | null;
}

/**
 * Deja el enlace en el correo nuevo y un aviso de seguridad en el actual (RN-06.4). Invalida antes
 * cualquier solicitud pendiente (RN-06.5). Lo comparten la solicitud y el reenvío.
 */
export async function emitirCambioDeCorreo(
  repos: ReposTransaccionales,
  generador: GeneradorTokenOpaco,
  ahora: Date,
  cuenta: { id: string; email: string },
  nuevoEmail: string,
  ip: string | null,
  reenvio: boolean,
): Promise<void> {
  await repos.tokens.invalidarVigentesPorCuenta(cuenta.id, 'cambio_email');
  const token = generador.generar();
  await repos.tokens.crear({
    cuentaId: cuenta.id,
    tipo: 'cambio_email',
    tokenHash: token.hash,
    expiraEn: new Date(ahora.getTime() + VIGENCIA_TOKEN_CAMBIO_CORREO_MS),
    emailNuevo: nuevoEmail,
  });
  await repos.outbox.encolar({ tipo: 'cambio_email_verificacion', destinatario: nuevoEmail, payload: { token: token.valor } });
  await repos.outbox.encolar({ tipo: 'cambio_email_aviso_actual', destinatario: cuenta.email, payload: { email_nuevo: nuevoEmail } });
  await repos.auditoria.registrar({
    tipo: 'email_change_requested',
    sujetoTipo: 'users',
    sujetoId: cuenta.id,
    actorId: cuenta.id,
    modulo: 'auth',
    datos: { nuevo_email: nuevoEmail, reenvio },
    ip,
  });
}

/**
 * CU-06 (v2) · Solicitar el cambio de correo (Fase 1, pasos 4 a 8).
 *  - Pasos 4-5 y A3: formato, coincidencia y diferencia con el actual, un mensaje por campo.
 *  - A2: la contraseña se verifica fuera de la transacción (argon2 es costoso). Cada error queda en
 *    la auditoría y, tras 5 en 15 minutos, el pedido se bloquea sin ni siquiera mirar la contraseña.
 *  - A4: un correo de otra cuenta se rechaza con el texto del CU.
 *  - RN-06.2: `users.email` no cambia hasta que se confirme el enlace.
 */
export class SolicitarCambioEmail {
  constructor(
    private readonly uow: UnidadDeTrabajo,
    private readonly hasher: HasherContrasena,
    private readonly generador: GeneradorTokenOpaco,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(input: SolicitarCambioEmailInput): Promise<{ mensaje: string; nuevoEmail: string }> {
    const nuevoEmail = normalizarEmail(input.nuevoEmail);
    const ip = input.ip ?? null;
    const ahora = this.reloj.ahora();

    const cuenta = await this.uow.transaccion((r) => r.cuentas.buscarPorId(input.cuentaId));
    if (cuenta === null || !cuenta.activa) throw new Error('Cuenta no encontrada');

    const errores = validarCambioCorreo(
      { nuevoEmail: input.nuevoEmail, confirmacion: input.confirmacion, contrasena: input.contrasena },
      cuenta.email,
    );
    if (errores.length > 0) throw new DatosCambioCorreoInvalidos(errores);

    const fallos = await this.uow.transaccion((r) =>
      r.auditoria.contarDesde('email_change_invalid_password', cuenta.id, new Date(ahora.getTime() - VENTANA_FALLOS_CAMBIO_CORREO_MS)),
    );
    if (fallos >= MAX_FALLOS_CONTRASENA_CAMBIO_CORREO) throw new DemasiadosIntentosCambioCorreo();

    if (!(await this.hasher.verificar(cuenta.hashPassword, input.contrasena))) {
      // Se audita en su propia transacción: el rechazo no debe deshacer el registro del intento.
      await this.uow.transaccion((r) =>
        r.auditoria.registrar({
          tipo: 'email_change_invalid_password',
          sujetoTipo: 'users',
          sujetoId: cuenta.id,
          actorId: cuenta.id,
          modulo: 'auth',
          datos: {},
          ip,
        }),
      );
      throw new ContrasenaIncorrecta();
    }

    await this.uow.transaccion(async (repos) => {
      if ((await repos.cuentas.buscarPorEmail(nuevoEmail)) !== null) throw new EmailYaRegistrado();
      await emitirCambioDeCorreo(repos, this.generador, ahora, cuenta, nuevoEmail, ip, false);
    });
    return { mensaje: MENSAJE_SOLICITUD_ENVIADA(nuevoEmail), nuevoEmail };
  }
}
