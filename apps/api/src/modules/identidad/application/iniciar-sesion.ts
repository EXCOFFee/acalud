import type { PerfilCuenta } from '../domain/cuenta';
import { normalizarEmail } from '../domain/email';
import { AccesoMovilSoloLudotecas, CredencialesInvalidas, CuentaBloqueada, CuentaDesactivada } from '../domain/errores';
import type { ContextoCuenta, CuentaRepository, IntentosLoginRepository } from '../domain/ports/cuenta.repository';
import type { GeneradorTokenOpaco, HasherContrasena, Reloj } from '../domain/ports/servicios';
import type { UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';
import { estaBloqueadoPorIntentos, ipBloqueada, ventanaDesde } from '../domain/politica-bloqueo';

export interface IniciarSesionInput {
  email: string;
  contrasena: string;
  ip: string | null;
  userAgent: string | null;
  /** CU-02 A8 (V96): con `'apk'` se exige membresía escolar `active` o `invited` y no ser admin. */
  cliente?: 'web' | 'apk';
}

export interface SesionCreada {
  token: string; // token opaco: cookie HttpOnly en la web, Bearer en la APK
  perfil: PerfilCuenta;
  capacidadesLimitadas: boolean;
  /** CU-02 paso 7: a qué contextos puede entrar (decide la redirección del paso 10). */
  contexto: ContextoCuenta;
}

const VIGENCIA_SESION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * CU-02 (v2) · Iniciar sesión.
 *
 *  1. Bloqueo vigente (A3, V69): 5 fallos por correo o 30 por IP en 15 minutos. Con el bloqueo
 *     vigente no se evalúan credenciales.
 *  2. Credenciales en tiempo constante (A2): con un correo inexistente se calcula igual un hash.
 *     El mensaje es el mismo exista o no la cuenta (RN-02.1).
 *  3. Cuenta desactivada (A4): se informa solo DESPUÉS de comprobar la contraseña, para no revelar
 *     a un tercero qué correos tienen cuenta.
 *  4. Acceso móvil (A8, V96): con `cliente: 'apk'` la cuenta debe tener al menos una escuela activa
 *     o una invitación pendiente y no ser admin. Se rechaza DESPUÉS de validar la contraseña (no
 *     revela membresías a terceros) y no suma un fallo de bloqueo: las credenciales eran correctas.
 *  5. Éxito: último acceso, sesión y auditoría `user_logged_in` en una transacción (RNF-03).
 *
 * Auditoría (V71): `login_failed` se asienta cuando la cuenta existe; los intentos con correos
 * inexistentes quedan en `login_attempts` (correo, IP y momento), porque `audit_log` exige una
 * entidad a la que apuntar.
 */
export class IniciarSesion {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly intentos: IntentosLoginRepository,
    private readonly uow: UnidadDeTrabajo,
    private readonly hasher: HasherContrasena,
    private readonly generador: GeneradorTokenOpaco,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(input: IniciarSesionInput): Promise<SesionCreada> {
    const email = normalizarEmail(input.email);
    const ahora = this.reloj.ahora();
    const desde = ventanaDesde(ahora);

    const fallosPrevios = await this.intentos.contarFallosDesde(email, desde);
    if (estaBloqueadoPorIntentos(fallosPrevios)) throw new CuentaBloqueada();
    if (input.ip !== null && ipBloqueada(await this.intentos.contarFallosDesdeIp(input.ip, desde))) {
      throw new CuentaBloqueada();
    }

    const cuenta = await this.cuentas.buscarPorEmail(email);
    if (cuenta === null) {
      await this.hasher.verificar(await this.hasher.hashDummy(), input.contrasena);
      await this.intentos.registrar(email, input.ip, 'failed');
      throw new CredencialesInvalidas();
    }

    const passwordOk = await this.hasher.verificar(cuenta.hashPassword, input.contrasena);
    if (!passwordOk) {
      await this.intentos.registrar(email, input.ip, 'failed');
      const recienBloqueada = estaBloqueadoPorIntentos(fallosPrevios + 1);
      await this.uow.transaccion(async (repos) => {
        await repos.auditoria.registrar({
          tipo: 'login_failed',
          sujetoTipo: 'users',
          sujetoId: cuenta.id,
          modulo: 'auth',
          datos: { motivo: 'credenciales', bloqueo: recienBloqueada },
          ip: input.ip,
        });
        // Aviso al titular, una sola vez: es el intento que dispara el bloqueo.
        if (recienBloqueada) await repos.outbox.encolar({ tipo: 'aviso-bloqueo', destinatario: email, payload: {} });
      });
      throw recienBloqueada ? new CuentaBloqueada() : new CredencialesInvalidas();
    }

    if (!cuenta.activa) {
      await this.uow.transaccion((repos) =>
        repos.auditoria.registrar({
          tipo: 'login_failed',
          sujetoTipo: 'users',
          sujetoId: cuenta.id,
          modulo: 'auth',
          datos: { motivo: 'cuenta_desactivada' },
          ip: input.ip,
        }),
      );
      throw new CuentaDesactivada();
    }

    let contexto: ContextoCuenta | null = null;
    if (input.cliente === 'apk') {
      contexto = await this.cuentas.contextoDe(cuenta.id);
      const sinMembresia = contexto.escuelas.length === 0 && contexto.invitaciones_pendientes === 0;
      if (contexto.es_admin || sinMembresia) {
        await this.uow.transaccion((repos) =>
          repos.auditoria.registrar({
            tipo: 'login_failed',
            sujetoTipo: 'users',
            sujetoId: cuenta.id,
            modulo: 'auth',
            datos: { motivo: 'apk_sin_membresia' },
            ip: input.ip,
          }),
        );
        throw new AccesoMovilSoloLudotecas();
      }
    }

    await this.intentos.registrar(email, input.ip, 'success');

    const sesion = await this.uow.transaccion(async (repos) => {
      await repos.cuentas.registrarUltimoLogin(cuenta.id, ahora);
      const token = this.generador.generar();
      await repos.sesiones.crear({
        cuentaId: cuenta.id,
        tokenHash: token.hash,
        ip: input.ip,
        userAgent: input.userAgent,
        expiraEn: new Date(ahora.getTime() + VIGENCIA_SESION_MS),
      });
      await repos.auditoria.registrar({
        tipo: 'user_logged_in',
        sujetoTipo: 'users',
        sujetoId: cuenta.id,
        actorId: cuenta.id,
        modulo: 'auth',
        datos: { ip: input.ip, userAgent: input.userAgent },
        ip: input.ip,
      });
      return token.valor;
    });

    return {
      token: sesion,
      perfil: cuenta.aPerfil(),
      capacidadesLimitadas: cuenta.capacidadesLimitadas,
      contexto: contexto ?? (await this.cuentas.contextoDe(cuenta.id)),
    };
  }
}
