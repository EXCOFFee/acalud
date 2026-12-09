import { Body, Controller, Delete, HttpCode, HttpException, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { limiteDeTasa } from '../../../../platform/http/limite-de-tasa.guard';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import type { PerfilCuenta } from '../../domain/cuenta';
import {
  ContrasenaFiltrada,
  CorreoYaRegistrado,
  CredencialesInvalidas,
  CuentaBloqueada,
  AccesoMovilSoloLudotecas,
  CuentaDesactivada,
  DatosRegistroInvalidos,
  RegistroBloqueado,
  DatosRestablecimientoInvalidos,
  TokenInvalido,
  EnlaceCambioCorreoInvalido,
  CorreoYaNoDisponible,
} from '../../domain/errores';
import { normalizarEmail } from '../../domain/email';
import type { ContextoCuenta } from '../../domain/ports/cuenta.repository';
import {
  MENSAJE_CONTRASENA_RESTABLECIDA,
  MENSAJE_DEMASIADAS_SOLICITUDES,
  MENSAJE_RECUPERACION_SOLICITADA,
} from '../../domain/recuperacion';
import { MENSAJE_REGISTRO_OK } from '../../domain/registro';
import { CerrarSesion } from '../../application/cerrar-sesion';
import { ConfirmarCambioEmail } from '../../application/confirmar-cambio-email';
import { IniciarSesion } from '../../application/iniciar-sesion';
import { RegistrarUsuario } from '../../application/registrar-usuario';
import { ReenviarVerificacion } from '../../application/reenviar-verificacion';
import { RestablecerContrasena } from '../../application/restablecer-contrasena';
import { SolicitarRecuperacion } from '../../application/solicitar-recuperacion';
import { ValidarEnlaceRecuperacion } from '../../application/validar-enlace-recuperacion';
import { VerificarEmail } from '../../application/verificar-email';
import { COOKIE_SESION, leerCookie } from './cookies';
import {
  type ConfirmarCambioEmailInput,
  confirmarCambioEmailSchema,
  type LoginInput,
  loginSchema,
  type RecuperacionInput,
  recuperacionSchema,
  type RegistroInput,
  registroSchema,
  type RestablecerInput,
  restablecerSchema,
  type ValidarEnlaceInput,
  validarEnlaceSchema,
  type VerificacionInput,
  verificacionSchema,
} from './esquemas';

const VIGENCIA_SESION_MS = 7 * 24 * 60 * 60 * 1000; // PA-05

export const PROBLEMA_CORREO_REGISTRADO = 'urn:acalud:problema:correo-registrado';
export const PROBLEMA_REGISTRO_INVALIDO = 'urn:acalud:problema:registro-invalido';
export const PROBLEMA_REGISTRO_BLOQUEADO = 'urn:acalud:problema:registro-bloqueado';
export const PROBLEMA_CREDENCIALES = 'urn:acalud:problema:credenciales-invalidas';
export const PROBLEMA_CUENTA_BLOQUEADA = 'urn:acalud:problema:cuenta-bloqueada';
export const PROBLEMA_CUENTA_DESACTIVADA = 'urn:acalud:problema:cuenta-desactivada';
export const PROBLEMA_APK_SOLO_LUDOTECAS = 'urn:acalud:problema:apk-solo-ludotecas';
export const PROBLEMA_RECUPERACION_INVALIDA = 'urn:acalud:problema:recuperacion-invalida';

/** RNF-02: tope de altas por IP y hora (ajustable con ACALUD_LIMITE_REGISTRO_POR_HORA). */
const limiteRegistro = limiteDeTasa({ nombre: 'registro', variableMax: 'ACALUD_LIMITE_REGISTRO_POR_HORA', maxPorDefecto: 30, ventanaMs: 60 * 60 * 1000 });
/** CU-04 A5: más de 3 solicitudes de recuperación en 15 minutos desde una IP o hacia un correo. */
const VENTANA_RECUPERACION_MS = 15 * 60 * 1000;
const limiteRecuperacionIp = limiteDeTasa({
  nombre: 'recuperacion-ip',
  variableMax: 'ACALUD_LIMITE_RECUPERACION_POR_IP',
  maxPorDefecto: 3,
  ventanaMs: VENTANA_RECUPERACION_MS,
  detalle: MENSAJE_DEMASIADAS_SOLICITUDES,
});
const limiteRecuperacionCorreo = limiteDeTasa({
  nombre: 'recuperacion-correo',
  variableMax: 'ACALUD_LIMITE_RECUPERACION_POR_CORREO',
  maxPorDefecto: 3,
  ventanaMs: VENTANA_RECUPERACION_MS,
  clave: (req) => {
    const email = (req.body as { email?: unknown } | undefined)?.email;
    return typeof email === 'string' && email.trim() !== '' ? normalizarEmail(email) : null;
  },
  detalle: MENSAJE_DEMASIADAS_SOLICITUDES,
});
/** CU-04 A2: piso de tiempo de la respuesta, para que "existe" y "no existe" tarden lo mismo. */
const PISO_RECUPERACION_MS_DEFECTO = 400;
const EMAIL_FORMATO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Reenvíos del correo de verificación por IP y hora. */
const limiteReenvio = limiteDeTasa({ nombre: 'reenvio-verificacion', variableMax: 'ACALUD_LIMITE_REENVIO_POR_HORA', maxPorDefecto: 10, ventanaMs: 60 * 60 * 1000 });

/** Traduce errores de dominio a HTTP; el filtro global les da forma RFC 9457 (2.4 §4). */
function mapearError(error: unknown): never {
  if (error instanceof ContrasenaFiltrada) {
    throw new HttpException(
      {
        type: PROBLEMA_REGISTRO_INVALIDO,
        title: 'Contraseña insegura',
        detail: error.message,
        errores: [{ campo: 'contrasena', mensaje: 'Esa contraseña figura en listas de contraseñas comprometidas. Elegí otra.' }],
      },
      422,
    );
  }
  if (error instanceof DatosRegistroInvalidos) {
    throw new HttpException({ type: PROBLEMA_REGISTRO_INVALIDO, title: 'Revisá los datos', detail: error.message, errores: error.errores }, 422);
  }
  if (error instanceof RegistroBloqueado) {
    throw new HttpException({ type: PROBLEMA_REGISTRO_BLOQUEADO, title: 'No se pudo procesar el registro', detail: error.message }, 422);
  }
  if (error instanceof CorreoYaRegistrado) {
    throw new HttpException({ type: PROBLEMA_CORREO_REGISTRADO, title: 'Correo ya registrado', detail: error.message }, 409);
  }
  if (error instanceof CredencialesInvalidas) {
    throw new HttpException({ type: PROBLEMA_CREDENCIALES, title: 'No autorizado', detail: error.message }, 401);
  }
  if (error instanceof CuentaBloqueada) {
    throw new HttpException({ type: PROBLEMA_CUENTA_BLOQUEADA, title: 'Ingreso bloqueado', detail: error.message }, 423);
  }
  if (error instanceof CuentaDesactivada) {
    throw new HttpException({ type: PROBLEMA_CUENTA_DESACTIVADA, title: 'Cuenta desactivada', detail: error.message }, 403);
  }
  if (error instanceof AccesoMovilSoloLudotecas) {
    throw new HttpException({ type: PROBLEMA_APK_SOLO_LUDOTECAS, title: 'Acceso móvil no disponible', detail: error.message }, 403);
  }
  if (error instanceof DatosRestablecimientoInvalidos) {
    throw new HttpException({ type: PROBLEMA_RECUPERACION_INVALIDA, title: 'Revisá los datos', detail: error.message, errores: error.errores }, 422);
  }
  if (error instanceof TokenInvalido || error instanceof EnlaceCambioCorreoInvalido) {
    throw new HttpException({ title: 'Enlace inválido', detail: error.message }, 410);
  }
  if (error instanceof CorreoYaNoDisponible) {
    throw new HttpException({ title: 'Correo no disponible', detail: error.message }, 409);
  }
  throw error;
}

interface RespuestaLogin {
  token: string;
  cuenta: PerfilCuenta;
  capacidades_limitadas: boolean;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly registrar: RegistrarUsuario,
    private readonly reenviar: ReenviarVerificacion,
    private readonly iniciar: IniciarSesion,
    private readonly cerrar: CerrarSesion,
    private readonly verificar: VerificarEmail,
    private readonly solicitarRecuperacion: SolicitarRecuperacion,
    private readonly restablecer: RestablecerContrasena,
    private readonly validarEnlace: ValidarEnlaceRecuperacion,
    private readonly confirmarCambioEmail: ConfirmarCambioEmail,
  ) {}

  /**
   * CU-01 (v2). Crea la cuenta `buyer`, abre la sesión (cookie HttpOnly + token para la APK) y
   * encola el correo de verificación. V65: un correo repetido se informa (409).
   */
  @Post('registro')
  @UseGuards(limiteRegistro)
  @HttpCode(201)
  async registro(
    @Body(new ZodValidationPipe(registroSchema)) input: RegistroInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RespuestaLogin & { mensaje: string }> {
    try {
      const alta = await this.registrar.ejecutar({
        ...input,
        ip: req.ip ?? null,
        userAgent: req.headers['user-agent'] ?? null,
      });
      this.setCookieSesion(res, alta.token);
      return { token: alta.token, cuenta: alta.perfil, capacidades_limitadas: true, mensaje: MENSAJE_REGISTRO_OK };
    } catch (error) {
      mapearError(error);
    }
  }

  /** CU-01 A5/A6. Reenvía el correo de verificación a la cuenta autenticada (invalida el anterior). */
  @Post('verificacion/reenvio')
  @UseGuards(AuthGuard, limiteReenvio)
  @HttpCode(200)
  async reenvioVerificacion(@Req() req: RequestAutenticada): Promise<{ mensaje: string; ya_verificada: boolean }> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    const enviado = await this.reenviar.ejecutar(req.autenticado.id);
    return enviado
      ? { mensaje: 'Te enviamos un nuevo correo para verificar tu dirección.', ya_verificada: false }
      : { mensaje: 'Tu correo ya está verificado.', ya_verificada: true };
  }

  /** CU-E02. Verifica el email por token, activa la cuenta e inicia sesión (cookie + token). */
  @Post('verificacion')
  @HttpCode(200)
  async verificacion(
    @Body(new ZodValidationPipe(verificacionSchema)) input: VerificacionInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RespuestaLogin> {
    try {
      const sesion = await this.verificar.ejecutar(input.token);
      this.setCookieSesion(res, sesion.token);
      return { token: sesion.token, cuenta: sesion.perfil, capacidades_limitadas: false };
    } catch (error) {
      mapearError(error);
    }
  }

  /**
   * CU-04 (v2) fase 1. Respuesta idéntica exista o no el correo, o esté desactivada la cuenta
   * (RN-04.1), y con el mismo tiempo (A2). Límite: 3 por IP y 3 por correo cada 15 minutos (A5).
   */
  @Post('recuperacion')
  @UseGuards(limiteRecuperacionIp, limiteRecuperacionCorreo)
  @HttpCode(202)
  async recuperacion(
    @Body(new ZodValidationPipe(recuperacionSchema)) input: RecuperacionInput,
    @Req() req: Request,
  ): Promise<{ mensaje: string }> {
    const email = input.email.trim();
    if (!EMAIL_FORMATO.test(email)) {
      throw new HttpException(
        {
          type: PROBLEMA_RECUPERACION_INVALIDA,
          title: 'Revisá los datos',
          detail: 'Revisá los datos del formulario',
          errores: [{ campo: 'email', mensaje: 'Ingresá un correo electrónico válido, con el formato vos@escuela.edu.ar.' }],
        },
        422,
      );
    }
    const inicio = Date.now();
    await this.solicitarRecuperacion.ejecutar(email, req.ip ?? null);
    const piso = Number(process.env['ACALUD_RECUPERACION_PISO_MS'] ?? PISO_RECUPERACION_MS_DEFECTO);
    const falta = piso - (Date.now() - inicio);
    if (falta > 0) await new Promise((resolver) => setTimeout(resolver, falta));
    return { mensaje: MENSAJE_RECUPERACION_SOLICITADA };
  }

  /** CU-04 paso 9. Comprueba el enlace sin consumirlo: 200 si sirve; 410 con el texto de A3 si no. */
  @Post('recuperacion/validar')
  @HttpCode(200)
  async validarEnlaceRecuperacion(
    @Body(new ZodValidationPipe(validarEnlaceSchema)) input: ValidarEnlaceInput,
  ): Promise<{ valido: true }> {
    try {
      await this.validarEnlace.ejecutar(input.token);
    } catch (error) {
      mapearError(error);
    }
    return { valido: true };
  }

  /**
   * CU-04 fase 2 (pasos 12-16). Fija la contraseña nueva, revoca TODAS las sesiones y consume el
   * enlace, en una transacción. Errores por campo (A4); enlace inválido → 410 (A3).
   */
  @Post('recuperacion/restablecer')
  @HttpCode(200)
  async restablecerContrasena(
    @Body(new ZodValidationPipe(restablecerSchema)) input: RestablecerInput,
    @Req() req: Request,
  ): Promise<{ mensaje: string }> {
    try {
      await this.restablecer.ejecutar({
        token: input.token,
        contrasenaNueva: input.contrasena_nueva,
        confirmacion: input.confirmar_contrasena,
        ip: req.ip ?? null,
      });
    } catch (error) {
      mapearError(error);
    }
    return { mensaje: MENSAJE_CONTRASENA_RESTABLECIDA };
  }

  /**
   * CU-06 pasos 10 a 12. Confirma el enlace enviado al correo nuevo y efectiviza el cambio. Cierra todas
   * las sesiones: la pantalla lleva a ingresar con el correo nuevo.
   */
  @Post('cambio-correo/confirmar')
  @HttpCode(200)
  async confirmarCambioCorreo(
    @Body(new ZodValidationPipe(confirmarCambioEmailSchema)) input: ConfirmarCambioEmailInput,
    @Req() req: Request,
  ): Promise<{ mensaje: string; email: string }> {
    try {
      return await this.confirmarCambioEmail.ejecutar(input.token, req.ip ?? null);
    } catch (error) {
      return mapearError(error);
    }
  }

  /**
   * CU-02 (v2). La web usa solo la cookie HttpOnly (nunca guarda el token: V72); la APK toma el
   * token del cuerpo y lo manda como Bearer, porque su WebView es de otro origen. `contexto` le
   * dice al cliente a dónde redirigir (paso 10). Con `cliente: 'apk'` (A8, V96) se exige membresía
   * escolar y no se emite cookie: la APK transporta el token solo como Bearer.
   */
  @Post('sesion')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) input: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RespuestaLogin & { contexto: ContextoCuenta }> {
    try {
      const sesion = await this.iniciar.ejecutar({
        email: input.email,
        contrasena: input.contrasena,
        ip: req.ip ?? null,
        userAgent: req.headers['user-agent'] ?? null,
        ...(input.cliente !== undefined && { cliente: input.cliente }),
      });
      if (input.cliente !== 'apk') this.setCookieSesion(res, sesion.token);
      return {
        token: sesion.token,
        cuenta: sesion.perfil,
        capacidades_limitadas: sesion.capacidadesLimitadas,
        contexto: sesion.contexto,
      };
    } catch (error) {
      mapearError(error);
    }
  }

  /**
   * CU-03 (v2). Revoca la sesión en el servidor, audita `user_logged_out` y expira la cookie con
   * los mismos atributos con que se creó. Idempotente (A2): sin sesión vigente responde igual y
   * lo informa en `ya_cerrada`.
   */
  @Delete('sesion')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<{ ya_cerrada: boolean }> {
    const token = this.extraerToken(req);
    const r = token === null ? { yaCerrada: true } : await this.cerrar.ejecutar(token, req.ip ?? null);
    res.clearCookie(COOKIE_SESION, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
    return { ya_cerrada: r.yaCerrada };
  }

  private setCookieSesion(res: Response, token: string): void {
    res.cookie(COOKIE_SESION, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: VIGENCIA_SESION_MS,
      path: '/',
    });
  }

  private extraerToken(req: Request): string | null {
    const auth = req.headers.authorization;
    if (auth !== undefined && auth.startsWith('Bearer ')) return auth.slice('Bearer '.length);
    return leerCookie(req.headers.cookie, COOKIE_SESION);
  }
}
