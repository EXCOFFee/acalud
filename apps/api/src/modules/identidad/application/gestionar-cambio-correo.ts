import { MENSAJE_SOLICITUD_CANCELADA, MENSAJE_SOLICITUD_ENVIADA } from '../domain/cambio-correo';
import { EmailYaRegistrado, EnlaceCambioCorreoInvalido } from '../domain/errores';
import type { GeneradorTokenOpaco, Reloj } from '../domain/ports/servicios';
import type { UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';
import { emitirCambioDeCorreo } from './solicitar-cambio-email';

export interface VistaCambioCorreo {
  email_actual: string;
  pendiente: { nuevo_email: string; vence_en: string } | null;
}

/** CU-06 paso 2: el correo actual y, si hay, la solicitud pendiente (con "Reenviar" y "Cancelar"). */
export class VerCambioCorreo {
  constructor(
    private readonly uow: UnidadDeTrabajo,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(cuentaId: string): Promise<VistaCambioCorreo | null> {
    return this.uow.transaccion(async (repos) => {
      const cuenta = await repos.cuentas.buscarPorId(cuentaId);
      if (cuenta === null) return null;
      const t = await repos.tokens.pendienteDeCuenta(cuentaId, 'cambio_email', this.reloj.ahora());
      return {
        email_actual: cuenta.email,
        pendiente: t !== null && t.emailNuevo !== null ? { nuevo_email: t.emailNuevo, vence_en: t.expiraEn.toISOString() } : null,
      };
    });
  }
}

/**
 * CU-06 paso 2 · "Reenviar enlace": emite un enlace nuevo para la misma dirección (el anterior queda
 * invalidado, RN-06.5). No pide la contraseña otra vez: ya se verificó al crear la solicitud y el
 * destino no cambia. Si la dirección la tomó otra cuenta mientras tanto, se rechaza (A4).
 */
export class ReenviarCambioCorreo {
  constructor(
    private readonly uow: UnidadDeTrabajo,
    private readonly generador: GeneradorTokenOpaco,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(cuentaId: string, ip: string | null): Promise<{ mensaje: string }> {
    const ahora = this.reloj.ahora();
    return this.uow.transaccion(async (repos) => {
      const cuenta = await repos.cuentas.buscarPorId(cuentaId);
      const t = cuenta === null ? null : await repos.tokens.pendienteDeCuenta(cuentaId, 'cambio_email', ahora);
      if (cuenta === null || t === null || t.emailNuevo === null) throw new EnlaceCambioCorreoInvalido();
      if ((await repos.cuentas.buscarPorEmail(t.emailNuevo)) !== null) throw new EmailYaRegistrado();
      await emitirCambioDeCorreo(repos, this.generador, ahora, cuenta, t.emailNuevo, ip, true);
      return { mensaje: MENSAJE_SOLICITUD_ENVIADA(t.emailNuevo) };
    });
  }
}

/** CU-06 A6 · Cancelar la solicitud pendiente. Es idempotente: si no hay nada pendiente, responde igual. */
export class CancelarCambioCorreo {
  constructor(private readonly uow: UnidadDeTrabajo) {}

  async ejecutar(cuentaId: string, ip: string | null): Promise<{ mensaje: string }> {
    await this.uow.transaccion(async (repos) => {
      await repos.tokens.invalidarVigentesPorCuenta(cuentaId, 'cambio_email');
      await repos.auditoria.registrar({
        tipo: 'email_change_cancelled',
        sujetoTipo: 'users',
        sujetoId: cuentaId,
        actorId: cuentaId,
        modulo: 'auth',
        datos: {},
        ip,
      });
    });
    return { mensaje: MENSAJE_SOLICITUD_CANCELADA };
  }
}
