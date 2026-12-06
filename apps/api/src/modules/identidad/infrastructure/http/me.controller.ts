import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  Post,
  Put,
  Req,
  UnauthorizedException,
  UseGuards,
  Inject,
} from '@nestjs/common';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { ActualizarPerfilPedagogico } from '../../application/actualizar-perfil-pedagogico';
import { CancelarCambioCorreo, ReenviarCambioCorreo, VerCambioCorreo, type VistaCambioCorreo } from '../../application/gestionar-cambio-correo';
import { SolicitarCambioEmail } from '../../application/solicitar-cambio-email';
import { limiteDeTasa } from '../../../../platform/http/limite-de-tasa.guard';
import { MENSAJE_DEMASIADOS_INTENTOS_CAMBIO } from '../../domain/cambio-correo';
import { VerPerfilPedagogico, type VistaPerfilPedagogico } from '../../application/ver-perfil-pedagogico';
import { type ContextoCuenta, CUENTA_REPOSITORY, type CuentaRepository } from '../../domain/ports/cuenta.repository';
import {
  ContrasenaIncorrecta,
  DatosCambioCorreoInvalidos,
  DatosPerfilInvalidos,
  DemasiadosIntentosCambioCorreo,
  EmailYaRegistrado,
  EnlaceCambioCorreoInvalido,
} from '../../domain/errores';
import { MENSAJE_PERFIL_ACTUALIZADO } from '../../domain/perfil-pedagogico';
import { type CambioEmailInput, cambioEmailSchema, type PerfilInput, perfilSchema } from './esquemas';

export const PROBLEMA_PERFIL_INVALIDO = 'urn:acalud:problema:perfil-invalido';
export const PROBLEMA_CAMBIO_CORREO_INVALIDO = 'urn:acalud:problema:cambio-correo-invalido';

/** CU-06 A7: solicitudes y reenvíos por cuenta y hora (ACALUD_LIMITE_CAMBIO_CORREO_POR_HORA). */
const VENTANA_CAMBIO_CORREO_MS = 60 * 60 * 1000;
const limiteCambioCorreo = limiteDeTasa({
  nombre: 'cambio-correo',
  variableMax: 'ACALUD_LIMITE_CAMBIO_CORREO_POR_HORA',
  maxPorDefecto: 5,
  ventanaMs: VENTANA_CAMBIO_CORREO_MS,
  clave: (req) => (req as unknown as RequestAutenticada).autenticado?.id ?? null,
  detalle: MENSAJE_DEMASIADOS_INTENTOS_CAMBIO,
});

function mapearError(error: unknown): never {
  if (error instanceof ContrasenaIncorrecta) {
    throw new HttpException({ title: 'No autorizado', detail: error.message, errores: [{ campo: 'contrasena', mensaje: error.message }] }, 401);
  }
  if (error instanceof EmailYaRegistrado) {
    throw new HttpException(
      { type: PROBLEMA_CAMBIO_CORREO_INVALIDO, title: 'Correo no disponible', detail: error.message, errores: [{ campo: 'nuevo_email', mensaje: error.message }] },
      422,
    );
  }
  if (error instanceof DatosCambioCorreoInvalidos) {
    throw new HttpException({ type: PROBLEMA_CAMBIO_CORREO_INVALIDO, title: 'Revisá los datos', detail: error.message, errores: error.errores }, 422);
  }
  if (error instanceof DemasiadosIntentosCambioCorreo) {
    throw new HttpException({ title: 'Demasiados intentos', detail: error.message }, 429);
  }
  if (error instanceof EnlaceCambioCorreoInvalido) {
    throw new HttpException({ title: 'Sin solicitud vigente', detail: error.message }, 410);
  }
  if (error instanceof DatosPerfilInvalidos) {
    throw new HttpException({ type: PROBLEMA_PERFIL_INVALIDO, title: 'Revisá los datos', detail: error.message, errores: error.errores }, 422);
  }
  throw error;
}

interface RespuestaPerfil {
  id: string;
  email: string;
  nombre: string;
  apellido: string;
  estado: string;
  es_admin: boolean;
  capacidades_limitadas: boolean;
}

/** CU-05 · Lo que muestra "Mi perfil" (y lo que devuelve al guardar). */
interface RespuestaPerfilPedagogico {
  nombre_completo: string;
  email: string;
  email_verificado: boolean;
  niveles: string[];
  materias: string[];
  notify_offers: boolean;
  catalogo: VistaPerfilPedagogico['catalogo'];
  instituciones: VistaPerfilPedagogico['instituciones'];
}

function aRespuesta(v: VistaPerfilPedagogico): RespuestaPerfilPedagogico {
  return {
    nombre_completo: v.perfil.nombreCompleto,
    email: v.perfil.email,
    email_verificado: v.perfil.emailVerificado,
    niveles: v.perfil.niveles,
    materias: v.perfil.materias,
    notify_offers: v.perfil.notifyOffers,
    catalogo: v.catalogo,
    instituciones: v.instituciones,
  };
}

/** GET /me · perfil propio. Demuestra la autenticación dual (cookie o Bearer) del AuthGuard. */
@Controller('me')
@UseGuards(AuthGuard)
export class MeController {
  constructor(
    private readonly actualizarPerfil: ActualizarPerfilPedagogico,
    private readonly verPerfilPedagogico: VerPerfilPedagogico,
    private readonly solicitarCambioEmail: SolicitarCambioEmail,
    private readonly verCambioCorreo: VerCambioCorreo,
    private readonly reenviarCambioCorreo: ReenviarCambioCorreo,
    private readonly cancelarCambioCorreo: CancelarCambioCorreo,
    @Inject(CUENTA_REPOSITORY) private readonly cuentas: CuentaRepository,
  ) {}

  @Get()
  async perfil(@Req() req: RequestAutenticada): Promise<RespuestaPerfil> {
    const cuenta = req.autenticado;
    if (cuenta === undefined) throw new UnauthorizedException();

    return { ...cuenta, capacidades_limitadas: req.capacidadesLimitadas ?? false };
  }

  /** CU-02 paso 7 y A1 · Contextos de la cuenta: escuelas activas, invitaciones pendientes y si es admin. */
  @Get('contexto')
  async contexto(@Req() req: RequestAutenticada): Promise<ContextoCuenta> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    return this.cuentas.contextoDe(req.autenticado.id);
  }

  /** CU-05 pasos 2 a 4 · Mi perfil: datos de la cuenta, elecciones, catálogos y membresías. */
  @Get('perfil')
  async verPerfil(@Req() req: RequestAutenticada): Promise<RespuestaPerfilPedagogico> {
    const cuenta = req.autenticado;
    if (cuenta === undefined) throw new UnauthorizedException();
    const vista = await this.verPerfilPedagogico.ejecutar(cuenta.id);
    if (vista === null) throw new UnauthorizedException();
    return aRespuesta(vista);
  }

  /**
   * CU-05 pasos 6 a 9 · Guarda nombre, niveles, materias y preferencia de novedades en una transacción.
   * Nunca modifica correo, contraseña, rol ni estado (RN-05.2): el cuerpo ni siquiera los admite.
   */
  @Put('perfil')
  async actualizar(
    @Req() req: RequestAutenticada,
    @Body(new ZodValidationPipe(perfilSchema)) input: PerfilInput,
  ): Promise<RespuestaPerfilPedagogico & { mensaje: string }> {
    const cuenta = req.autenticado;
    if (cuenta === undefined) throw new UnauthorizedException();
    try {
      await this.actualizarPerfil.ejecutar({ ...input, cuentaId: cuenta.id, ip: req.ip ?? null });
    } catch (error) {
      mapearError(error);
    }
    const vista = await this.verPerfilPedagogico.ejecutar(cuenta.id);
    if (vista === null) throw new UnauthorizedException();
    return { ...aRespuesta(vista), mensaje: MENSAJE_PERFIL_ACTUALIZADO };
  }

  /** CU-06 paso 2 · El correo actual y la solicitud de cambio pendiente, si la hay. */
  @Get('cambio-correo')
  async verCambio(@Req() req: RequestAutenticada): Promise<VistaCambioCorreo> {
    const cuenta = req.autenticado;
    if (cuenta === undefined) throw new UnauthorizedException();
    const vista = await this.verCambioCorreo.ejecutar(cuenta.id);
    if (vista === null) throw new UnauthorizedException();
    return vista;
  }

  /** CU-06 pasos 4 a 8 · No efectiviza el cambio: envía el enlace al correo nuevo y un aviso al actual. */
  @Post('cambio-correo')
  @UseGuards(limiteCambioCorreo)
  @HttpCode(202)
  async cambioCorreo(
    @Req() req: RequestAutenticada,
    @Body(new ZodValidationPipe(cambioEmailSchema)) input: CambioEmailInput,
  ): Promise<{ mensaje: string }> {
    const cuenta = req.autenticado;
    if (cuenta === undefined) throw new UnauthorizedException();
    try {
      const r = await this.solicitarCambioEmail.ejecutar({
        cuentaId: cuenta.id,
        nuevoEmail: input.nuevo_email,
        confirmacion: input.confirmar_email,
        contrasena: input.contrasena,
        ip: req.ip ?? null,
      });
      return { mensaje: r.mensaje };
    } catch (error) {
      return mapearError(error);
    }
  }

  /** CU-06 paso 2 · "Reenviar enlace" de la solicitud pendiente. */
  @Post('cambio-correo/reenvio')
  @UseGuards(limiteCambioCorreo)
  @HttpCode(202)
  async reenviar(@Req() req: RequestAutenticada): Promise<{ mensaje: string }> {
    const cuenta = req.autenticado;
    if (cuenta === undefined) throw new UnauthorizedException();
    try {
      return await this.reenviarCambioCorreo.ejecutar(cuenta.id, req.ip ?? null);
    } catch (error) {
      return mapearError(error);
    }
  }

  /** CU-06 A6 · "Cancelar solicitud pendiente". */
  @Delete('cambio-correo')
  async cancelar(@Req() req: RequestAutenticada): Promise<{ mensaje: string }> {
    const cuenta = req.autenticado;
    if (cuenta === undefined) throw new UnauthorizedException();
    return this.cancelarCambioCorreo.ejecutar(cuenta.id, req.ip ?? null);
  }
}
