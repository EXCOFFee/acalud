import { normalizarEmail } from '../domain/email';
import type { GeneradorTokenOpaco, Reloj } from '../domain/ports/servicios';
import type { UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';
import { VIGENCIA_TOKEN_RECUPERACION_MS } from '../domain/recuperacion';

/**
 * CU-04 (v2) · Solicitar recuperación de contraseña (Fase 1).
 *
 *  - Anti-enumeración (RN-04.1): el resultado visible es siempre el mismo. El controlador además
 *    iguala el tiempo de respuesta (A2).
 *  - Solo con una cuenta activa se crea el enlace: invalida los vigentes del mismo usuario
 *    (RN-04.3), guarda únicamente el hash (RN-04.2), encola el correo y audita
 *    `password_reset_requested`, todo en una transacción.
 *  - Cuenta desactivada: no se emite enlace ni correo, pero el intento queda auditado (A2).
 *  - Correo inexistente: no hay entidad a la que apuntar en `audit_log`; no se registra nada.
 */
export class SolicitarRecuperacion {
  constructor(
    private readonly uow: UnidadDeTrabajo,
    private readonly generador: GeneradorTokenOpaco,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(emailCrudo: string, ip: string | null = null): Promise<void> {
    const email = normalizarEmail(emailCrudo);
    await this.uow.transaccion(async (repos) => {
      const cuenta = await repos.cuentas.buscarPorEmail(email);
      if (cuenta === null) return;

      if (!cuenta.activa) {
        await repos.auditoria.registrar({
          tipo: 'password_reset_requested',
          sujetoTipo: 'users',
          sujetoId: cuenta.id,
          modulo: 'auth',
          datos: { motivo: 'cuenta_desactivada', enlace_enviado: false },
          ip,
        });
        return;
      }

      await repos.tokens.invalidarVigentesPorCuenta(cuenta.id, 'recuperacion_password');
      const token = this.generador.generar();
      await repos.tokens.crear({
        cuentaId: cuenta.id,
        tipo: 'recuperacion_password',
        tokenHash: token.hash,
        expiraEn: new Date(this.reloj.ahora().getTime() + VIGENCIA_TOKEN_RECUPERACION_MS),
      });
      await repos.outbox.encolar({
        tipo: 'recuperacion_password',
        destinatario: email,
        payload: { token: token.valor },
      });
      await repos.auditoria.registrar({
        tipo: 'password_reset_requested',
        sujetoTipo: 'users',
        sujetoId: cuenta.id,
        modulo: 'auth',
        datos: { enlace_enviado: true },
        ip,
      });
    });
  }
}
