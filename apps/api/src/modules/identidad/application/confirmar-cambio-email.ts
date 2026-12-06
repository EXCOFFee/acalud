import { MENSAJE_CORREO_ACTUALIZADO } from '../domain/cambio-correo';
import { CorreoYaNoDisponible, EnlaceCambioCorreoInvalido } from '../domain/errores';
import type { GeneradorTokenOpaco, Reloj } from '../domain/ports/servicios';
import type { UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';

/**
 * CU-06 (v2) · Confirmar el cambio de correo (Fase 2, pasos 10 a 12).
 *  - RNF-03: el enlace se lee con `FOR UPDATE`; dos pedidos con el mismo enlace se serializan.
 *  - Paso 10: enlace válido, cuenta activa y correo todavía libre. Enlace inexistente, vencido, usado
 *    o de una cuenta desactivada → A5.
 *  - A4 (condición de carrera): si otra cuenta tomó el correo, el enlace se invalida y se avisa; el
 *    resultado se devuelve y se lanza DESPUÉS de cerrar la transacción para que la invalidación persista.
 *  - Paso 11, una transacción: `users.email` y `email_verified`, enlace usado, TODAS las sesiones
 *    revocadas (V85), auditoría `email_changed` y confirmación a ambas casillas (RN-06.4).
 */
export class ConfirmarCambioEmail {
  constructor(
    private readonly uow: UnidadDeTrabajo,
    private readonly generador: GeneradorTokenOpaco,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(tokenOpaco: string, ip: string | null = null): Promise<{ mensaje: string; email: string }> {
    const hash = this.generador.hashDe(tokenOpaco);
    const r = await this.uow.transaccion(async (repos) => {
      const ahora = this.reloj.ahora();
      const token = await repos.tokens.buscarVigentePorHash(hash, 'cambio_email', ahora, true);
      if (token === null || token.emailNuevo === null) return 'invalido' as const;

      const cuenta = await repos.cuentas.buscarPorId(token.cuentaId);
      if (cuenta === null || !cuenta.activa) return 'invalido' as const;

      const ocupante = await repos.cuentas.buscarPorEmail(token.emailNuevo);
      if (ocupante !== null && ocupante.id !== cuenta.id) {
        await repos.tokens.marcarUsado(token.id);
        return 'ocupado' as const;
      }

      await repos.cuentas.actualizarEmail(cuenta.id, token.emailNuevo);
      await repos.cuentas.verificar(cuenta.id);
      await repos.tokens.marcarUsado(token.id);
      await repos.sesiones.revocarTodasDeCuenta(cuenta.id, ahora);
      await repos.outbox.encolar({
        tipo: 'cambio_email_confirmado_anterior',
        destinatario: cuenta.email, // el correo VIEJO, leído antes de la actualización
        payload: { email_nuevo: token.emailNuevo },
      });
      await repos.outbox.encolar({ tipo: 'cambio_email_confirmado_nuevo', destinatario: token.emailNuevo, payload: {} });
      await repos.auditoria.registrar({
        tipo: 'email_changed',
        sujetoTipo: 'users',
        sujetoId: cuenta.id,
        actorId: cuenta.id,
        modulo: 'auth',
        datos: { email_anterior: cuenta.email, email_nuevo: token.emailNuevo },
        ip,
      });
      return { email: token.emailNuevo };
    });
    if (r === 'invalido') throw new EnlaceCambioCorreoInvalido();
    if (r === 'ocupado') throw new CorreoYaNoDisponible();
    return { mensaje: MENSAJE_CORREO_ACTUALIZADO(r.email), email: r.email };
  }
}
