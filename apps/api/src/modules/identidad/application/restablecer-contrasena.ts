import { DatosRestablecimientoInvalidos, TokenInvalido } from '../domain/errores';
import type {
  GeneradorTokenOpaco,
  HasherContrasena,
  Reloj,
  VerificadorContrasenaFiltrada,
} from '../domain/ports/servicios';
import type { UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';
import { ventanaDesde } from '../domain/politica-bloqueo';
import {
  MENSAJE_CONTRASENA_FILTRADA,
  MENSAJE_CONTRASENA_IGUAL_A_LA_ACTUAL,
  validarNuevaContrasena,
} from '../domain/recuperacion';

export interface RestablecerContrasenaInput {
  token: string;
  contrasenaNueva: string;
  confirmacion: string;
  ip?: string | null;
}

/**
 * CU-04 (v2) · Restablecer contraseña (Fase 2, pasos 9 a 15).
 *
 *  - A4: fortaleza, coincidencia y contraseña filtrada se validan ANTES de mirar el enlace: un error
 *    ahí no lo consume. Que sea igual a la actual (RN-04.5) solo se sabe con la cuenta, así que se
 *    comprueba dentro de la transacción y la deshace entera.
 *  - RNF-03: el enlace se lee con `FOR UPDATE`; dos pedidos simultáneos no lo consumen dos veces.
 *  - Una transacción: nueva contraseña, enlace usado, TODAS las sesiones revocadas (RN-04.4), bloqueo
 *    de ingreso por intentos fallidos limpiado, auditoría `password_reset_completed` y aviso de seguridad.
 *  - Enlace inexistente, vencido, usado o de una cuenta desactivada → `TokenInvalido` (A3).
 *  - Si la cuenta no estaba verificada, restablecer la contraseña por el enlace del correo también la
 *    verifica (decisión del usuario, V78): el enlace prueba que controla ese correo.
 */
export class RestablecerContrasena {
  constructor(
    private readonly uow: UnidadDeTrabajo,
    private readonly hasher: HasherContrasena,
    private readonly generador: GeneradorTokenOpaco,
    private readonly filtrada: VerificadorContrasenaFiltrada,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(input: RestablecerContrasenaInput): Promise<void> {
    const errores = validarNuevaContrasena(input.contrasenaNueva, input.confirmacion);
    if (errores.length === 0 && (await this.filtrada.esFiltrada(input.contrasenaNueva))) {
      errores.push({ campo: 'contrasena_nueva', mensaje: MENSAJE_CONTRASENA_FILTRADA });
    }
    if (errores.length > 0) throw new DatosRestablecimientoInvalidos(errores);

    const hashToken = this.generador.hashDe(input.token);

    await this.uow.transaccion(async (repos) => {
      const ahora = this.reloj.ahora();
      const token = await repos.tokens.buscarVigentePorHash(hashToken, 'recuperacion_password', ahora, true);
      if (token === null) throw new TokenInvalido();

      const cuenta = await repos.cuentas.buscarPorId(token.cuentaId);
      if (cuenta === null || !cuenta.activa) throw new TokenInvalido();

      // RN-04.5: no se reutiliza la contraseña vigente.
      if (await this.hasher.verificar(cuenta.hashPassword, input.contrasenaNueva)) {
        throw new DatosRestablecimientoInvalidos([{ campo: 'contrasena_nueva', mensaje: MENSAJE_CONTRASENA_IGUAL_A_LA_ACTUAL }]);
      }

      await repos.cuentas.actualizarContrasena(cuenta.id, await this.hasher.hash(input.contrasenaNueva));
      await repos.cuentas.verificar(cuenta.id); // idempotente si ya estaba verificada
      await repos.tokens.marcarUsado(token.id);
      await repos.sesiones.revocarTodasDeCuenta(cuenta.id, ahora);
      await repos.intentos.limpiarFallosDesde(cuenta.email, ventanaDesde(ahora));
      await repos.outbox.encolar({ tipo: 'recuperacion_confirmada', destinatario: cuenta.email, payload: {} });
      await repos.auditoria.registrar({
        tipo: 'password_reset_completed',
        sujetoTipo: 'users',
        sujetoId: cuenta.id,
        modulo: 'auth',
        datos: {},
        ip: input.ip ?? null,
      });
    });
  }
}
