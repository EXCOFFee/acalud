import type { GeneradorTokenOpaco, Reloj } from '../domain/ports/servicios';
import type { UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';

const VIGENCIA_TOKEN_VERIFICACION_MS = 24 * 60 * 60 * 1000;

/**
 * CU-01 A5/A6 · Reenviar el correo de verificación. Invalida los tokens `email_verify` previos de
 * la cuenta y emite uno nuevo (vigente 24 h). Si el correo ya está verificado no hace nada.
 */
export class ReenviarVerificacion {
  constructor(
    private readonly uow: UnidadDeTrabajo,
    private readonly generador: GeneradorTokenOpaco,
    private readonly reloj: Reloj,
  ) {}

  /** Devuelve `true` si se envió un correo nuevo y `false` si la cuenta ya estaba verificada. */
  async ejecutar(cuentaId: string): Promise<boolean> {
    return this.uow.transaccion(async (repos) => {
      const cuenta = await repos.cuentas.buscarPorId(cuentaId);
      if (cuenta === null || !cuenta.capacidadesLimitadas) return false;

      await repos.tokens.invalidarVigentesPorCuenta(cuenta.id, 'verificacion_email');
      const token = this.generador.generar();
      await repos.tokens.crear({
        cuentaId: cuenta.id,
        tipo: 'verificacion_email',
        tokenHash: token.hash,
        expiraEn: new Date(this.reloj.ahora().getTime() + VIGENCIA_TOKEN_VERIFICACION_MS),
      });
      await repos.outbox.encolar({
        tipo: 'verificacion_email',
        destinatario: cuenta.email,
        payload: { token: token.valor },
      });
      return true;
    });
  }
}
