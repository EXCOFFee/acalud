import {
  Body,
  Controller,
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
import { SolicitarCambioEmail } from '../../application/solicitar-cambio-email';
import { VerPerfilPedagogico, type VistaPerfilPedagogico } from '../../application/ver-perfil-pedagogico';
import { type ContextoCuenta, CUENTA_REPOSITORY, type CuentaRepository } from '../../domain/ports/cuenta.repository';
import {
  ContrasenaIncorrecta,
  EmailIgualAlActual,
  DatosPerfilInvalidos,
  EmailYaRegistrado,
} from '../../domain/errores';
import { MENSAJE_PERFIL_ACTUALIZADO } from '../../domain/perfil-pedagogico';
import { type CambioEmailInput, cambioEmailSchema, type PerfilInput, perfilSchema } from './esquemas';

export const PROBLEMA_PERFIL_INVALIDO = 'urn:acalud:problema:perfil-invalido';

function mapearError(error: unknown): never {
  if (error instanceof ContrasenaIncorrecta) {
    throw new HttpException({ title: 'No autorizado', detail: error.message }, 401);
  }
  if (error instanceof EmailYaRegistrado) {
    throw new HttpException({ title: 'Correo no disponible', detail: error.message }, 422);
  }
  if (error instanceof EmailIgualAlActual) {
    throw new HttpException({ title: 'Correo inválido', detail: error.message }, 422);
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

  /** CU-34 (pasos 1-13). No efectiviza el cambio: envía el testigo de verificación al correo nuevo. */
  @Post('cambio-correo')
  @HttpCode(202)
  async cambioCorreo(
    @Req() req: RequestAutenticada,
    @Body(new ZodValidationPipe(cambioEmailSchema)) input: CambioEmailInput,
  ): Promise<{ mensaje: string }> {
    const cuenta = req.autenticado;
    if (cuenta === undefined) throw new UnauthorizedException();

    try {
      await this.solicitarCambioEmail.ejecutar({
        cuentaId: cuenta.id,
        nuevoEmail: input.nuevo_email,
        contrasena: input.contrasena,
      });
    } catch (error) {
      mapearError(error);
    }
    return {
      mensaje: 'Se ha enviado un enlace de verificación a tu nuevo correo. Revisá tu bandeja de entrada.',
    };
  }
}
