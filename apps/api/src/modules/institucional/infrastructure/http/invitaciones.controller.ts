import {
  Controller,
  Get,
  HttpCode,
  HttpException,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import {
  AceptarInvitacion,
  type InvitacionDto,
  RechazarInvitacion,
  type UsuarioInvitado,
  VerMisInvitaciones,
} from '../../application/plantel';
import { InvitacionNoEncontrada, YaEsMiembroDeLaInstitucion } from '../../domain/errores';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function usuario(req: RequestAutenticada): UsuarioInvitado {
  if (req.autenticado === undefined) throw new UnauthorizedException();
  return { id: req.autenticado.id, email: req.autenticado.email, verificado: req.autenticado.estado === 'verificada' };
}

function mapearError(error: unknown): never {
  if (error instanceof InvitacionNoEncontrada) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  if (error instanceof YaEsMiembroDeLaInstitucion) {
    throw new HttpException({ title: 'Conflicto', detail: error.message }, 409);
  }
  throw error;
}

/** CU-21 (v2) A3 · El docente invitado ve, acepta o rechaza sus invitaciones al plantel. */
@Controller('docentes/me/invitaciones')
@UseGuards(AuthGuard)
export class InvitacionesController {
  constructor(
    private readonly verMisInvitaciones: VerMisInvitaciones,
    private readonly aceptarInvitacion: AceptarInvitacion,
    private readonly rechazarInvitacion: RechazarInvitacion,
  ) {}

  @Get()
  async listar(@Req() req: RequestAutenticada): Promise<{ invitaciones: InvitacionDto[] }> {
    return this.verMisInvitaciones.ejecutar(usuario(req));
  }

  @Post(':miembro_id/aceptacion')
  @HttpCode(200)
  async aceptar(
    @Req() req: RequestAutenticada,
    @Param('miembro_id') miembroId: string,
  ): Promise<{ institucion_id: string }> {
    const u = usuario(req);
    if (!UUID_RE.test(miembroId)) throw new HttpException({ title: 'No encontrado', detail: 'Recurso inexistente' }, 404);
    try {
      return await this.aceptarInvitacion.ejecutar(u, miembroId);
    } catch (e) {
      mapearError(e);
    }
  }

  @Post(':miembro_id/rechazo')
  @HttpCode(204)
  async rechazar(@Req() req: RequestAutenticada, @Param('miembro_id') miembroId: string): Promise<void> {
    const u = usuario(req);
    if (!UUID_RE.test(miembroId)) throw new HttpException({ title: 'No encontrado', detail: 'Recurso inexistente' }, 404);
    try {
      await this.rechazarInvitacion.ejecutar(u, miembroId);
    } catch (e) {
      mapearError(e);
    }
  }
}
