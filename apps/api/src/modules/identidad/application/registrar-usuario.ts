import { randomUUID } from 'node:crypto';
import type { PerfilCuenta } from '../domain/cuenta';
import { normalizarEmail } from '../domain/email';
import { ContrasenaFiltrada, CorreoYaRegistrado, DatosRegistroInvalidos, RegistroBloqueado } from '../domain/errores';
import type {
  GeneradorTokenOpaco,
  HasherContrasena,
  Reloj,
  VerificadorContrasenaFiltrada,
} from '../domain/ports/servicios';
import type { UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';
import { detectarBot, validarRegistro, VERSION_TERMINOS } from '../domain/registro';

export interface RegistrarUsuarioInput {
  nombre_completo?: unknown;
  email?: unknown;
  contrasena?: unknown;
  confirmar_contrasena?: unknown;
  acepta_terminos?: unknown;
  /** V90: trampa anti-bot y tiempo en pantalla (ms). */
  sitio_web?: unknown;
  ms_formulario?: unknown;
  ip: string | null;
  userAgent: string | null;
}

export interface UsuarioRegistrado {
  /** Token de sesión: cookie HttpOnly en la web, Bearer en la APK. */
  token: string;
  perfil: PerfilCuenta;
}

const VIGENCIA_TOKEN_VERIFICACION_MS = 24 * 60 * 60 * 1000; // CU-01 paso 7: +24 h
const VIGENCIA_SESION_MS = 7 * 24 * 60 * 60 * 1000; // PA-05

/** PostgreSQL: violación de restricción UNIQUE (dos altas simultáneas con el mismo correo). */
function esViolacionUnica(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';
}

/**
 * CU-01 (v2) · Registrar Usuario. En UNA transacción crea la cuenta (`buyer`, correo sin verificar),
 * el token de verificación (solo su hash), la sesión, el correo en la outbox y la auditoría
 * (RNF-03, RNF-06). Si algo falla, no queda nada (escenario de fallo). El correo de verificación
 * se despacha de forma asíncrona: si el envío falla, la cuenta persiste y se puede reenviar (A6).
 *
 * V65: si el correo ya existe se informa de forma explícita (A2); la contención del abuso queda en
 * el límite de intentos por IP del controlador (RNF-02).
 */
export class RegistrarUsuario {
  constructor(
    private readonly uow: UnidadDeTrabajo,
    private readonly hasher: HasherContrasena,
    private readonly generador: GeneradorTokenOpaco,
    private readonly filtrada: VerificadorContrasenaFiltrada,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(input: RegistrarUsuarioInput): Promise<UsuarioRegistrado> {
    const motivo = detectarBot(input);
    if (motivo !== null) {
      // V90: se deja constancia (sin el correo en claro) y se responde igual que ante cualquier rechazo.
      await this.uow.transaccion(async (repos) => {
        await repos.auditoria.registrar({
          tipo: 'registration_blocked_bot',
          sujetoTipo: 'registration_attempt',
          sujetoId: randomUUID(),
          modulo: 'auth',
          datos: { motivo, ms_formulario: typeof input.ms_formulario === 'number' ? input.ms_formulario : null },
          ip: input.ip,
        });
      });
      throw new RegistroBloqueado();
    }

    const validado = validarRegistro(input);
    if (!validado.ok) throw new DatosRegistroInvalidos(validado.errores);
    const { nombreCompleto, contrasena } = validado.datos;
    if (await this.filtrada.esFiltrada(contrasena)) throw new ContrasenaFiltrada();

    const email = normalizarEmail(validado.datos.email);
    const hash = await this.hasher.hash(contrasena);
    const ahora = this.reloj.ahora();

    try {
      return await this.uow.transaccion(async (repos) => {
        if ((await repos.cuentas.buscarPorEmail(email)) !== null) throw new CorreoYaRegistrado();

        const cuenta = await repos.cuentas.crear({ email, hashPassword: hash, nombreCompleto });
        await repos.cuentas.registrarUltimoLogin(cuenta.id, ahora);

        const verificacion = this.generador.generar();
        await repos.tokens.crear({
          cuentaId: cuenta.id,
          tipo: 'verificacion_email',
          tokenHash: verificacion.hash,
          expiraEn: new Date(ahora.getTime() + VIGENCIA_TOKEN_VERIFICACION_MS),
        });
        await repos.outbox.encolar({
          tipo: 'verificacion_email',
          destinatario: email,
          payload: { token: verificacion.valor },
        });

        const sesion = this.generador.generar();
        await repos.sesiones.crear({
          cuentaId: cuenta.id,
          tokenHash: sesion.hash,
          ip: input.ip,
          userAgent: input.userAgent,
          expiraEn: new Date(ahora.getTime() + VIGENCIA_SESION_MS),
        });

        // V66: la aceptación de Términos y Privacidad (Ley 25.326) queda asentada en la auditoría.
        await repos.auditoria.registrar({
          tipo: 'user_registered',
          sujetoTipo: 'users',
          sujetoId: cuenta.id,
          actorId: cuenta.id,
          modulo: 'auth',
          datos: { terminos_aceptados: true, terminos_version: VERSION_TERMINOS, aceptados_en: ahora.toISOString() },
          ip: input.ip,
        });

        return { token: sesion.valor, perfil: cuenta.aPerfil() };
      });
    } catch (error) {
      // Carrera: otra alta con el mismo correo ganó entre la consulta y el INSERT.
      if (esViolacionUnica(error)) throw new CorreoYaRegistrado();
      throw error;
    }
  }
}
