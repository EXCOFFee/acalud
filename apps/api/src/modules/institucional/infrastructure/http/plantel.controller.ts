import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import {
  CambiarRolMiembro,
  InvitarMiembro,
  type MiembroDto,
  ReenviarInvitacion,
  RehabilitarMiembro,
  RevocarMiembro,
  VerPlantel,
} from '../../application/plantel';
import {
  CorreoSinCuenta,
  EstadoMiembroNoPermite,
  InvitacionNoPendiente,
  MiembroNoEncontrado,
  MiembroRevocado,
  MiembroYaEnPlantel,
  PlantelNoVisible,
  RevocacionConPrestamosAbiertos,
  SoloEncargadoGestionaPlantel,
  UltimoEncargadoActivo,
} from '../../domain/errores';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** RFC 9457 `type` de los problemas que el frontend necesita distinguir sin comparar textos. */
export const PROBLEMA = {
  correoSinCuenta: 'urn:acalud:problema:correo-sin-cuenta', // CU-21 A2: pedir confirmación
  miembroRevocado: 'urn:acalud:problema:miembro-revocado', // CU-21 A4: ofrecer "Rehabilitar"
  invitacionPendiente: 'urn:acalud:problema:invitacion-pendiente', // CU-21 A4: ofrecer "Reenviar"
} as const;

const plantelQuerySchema = z.object({
  estado: z.enum(['invited', 'active', 'revoked']).optional(),
  q: z.string().trim().max(100).optional(),
});
type PlantelQuery = z.infer<typeof plantelQuerySchema>;

const invitarSchema = z.object({
  email: z.string().trim().email('Ingresá un correo electrónico válido.').max(255), // paso 7 / A8
  rol: z.enum(['docente', 'encargado']).default('docente'), // paso 5: "Docente por defecto"
  invitar_sin_cuenta: z.boolean().default(false), // A2: confirmación del Encargado
});
type InvitarBody = z.infer<typeof invitarSchema>;

const rolSchema = z.object({ rol: z.enum(['docente', 'encargado']) });
type RolBody = z.infer<typeof rolSchema>;

function noEncontrado(): never {
  throw new HttpException({ title: 'No encontrado', detail: 'Recurso inexistente' }, 404);
}

function mapearError(error: unknown): never {
  if (error instanceof PlantelNoVisible || error instanceof MiembroNoEncontrado) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  if (error instanceof SoloEncargadoGestionaPlantel) {
    throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403); // A1
  }
  if (error instanceof CorreoSinCuenta) {
    throw new HttpException({ type: PROBLEMA.correoSinCuenta, title: 'Correo sin cuenta', detail: error.message }, 409);
  }
  if (error instanceof MiembroRevocado) {
    throw new HttpException({ type: PROBLEMA.miembroRevocado, title: 'Miembro revocado', detail: error.message }, 409);
  }
  if (error instanceof MiembroYaEnPlantel) {
    const type = error.estado === 'invited' ? PROBLEMA.invitacionPendiente : undefined;
    throw new HttpException({ ...(type ? { type } : {}), title: 'Ya está en el plantel', detail: error.message }, 409);
  }
  if (
    error instanceof InvitacionNoPendiente ||
    error instanceof EstadoMiembroNoPermite ||
    error instanceof RevocacionConPrestamosAbiertos || // A5 / RN-21.2
    error instanceof UltimoEncargadoActivo // A5, A6 / RN-21.3
  ) {
    throw new HttpException({ title: 'Conflicto', detail: error.message }, 409);
  }
  throw error;
}

/** CU-21 (v2) · Gestionar Plantel Docente Institucional — lado del Encargado. */
@Controller('instituciones/:institucion_id/plantel')
@UseGuards(AuthGuard)
export class PlantelController {
  constructor(
    private readonly verPlantel: VerPlantel,
    private readonly invitarMiembro: InvitarMiembro,
    private readonly reenviarInvitacion: ReenviarInvitacion,
    private readonly revocarMiembro: RevocarMiembro,
    private readonly cambiarRolMiembro: CambiarRolMiembro,
    private readonly rehabilitarMiembro: RehabilitarMiembro,
  ) {}

  /** Paso 3: grilla del plantel (filtro por estado, búsqueda por nombre/correo). */
  @Get()
  async listar(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Query(new ZodValidationPipe(plantelQuerySchema)) query: PlantelQuery,
  ): Promise<{ miembros: MiembroDto[] }> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) noEncontrado();
    try {
      return await this.verPlantel.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        estado: query.estado,
        texto: query.q,
      });
    } catch (e) {
      mapearError(e);
    }
  }

  /** Pasos 4–11 (+ A2, A4): invitar un docente o co-encargado. */
  @Post('invitaciones')
  @HttpCode(201)
  async invitar(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Body(new ZodValidationPipe(invitarSchema)) body: InvitarBody,
  ): Promise<{ miembro: MiembroDto }> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) noEncontrado();
    try {
      return await this.invitarMiembro.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        email: body.email,
        rol: body.rol,
        invitarSinCuenta: body.invitar_sin_cuenta,
      });
    } catch (e) {
      mapearError(e);
    }
  }

  /** A4: reenviar una invitación pendiente. */
  @Post(':miembro_id/reenvio')
  @HttpCode(200)
  async reenviar(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Param('miembro_id') miembroId: string,
  ): Promise<{ miembro: MiembroDto }> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(miembroId)) noEncontrado();
    try {
      return await this.reenviarInvitacion.ejecutar({ institucionId, usuarioId: req.autenticado.id, miembroId });
    } catch (e) {
      mapearError(e);
    }
  }

  /** A5: revocar acceso (bloqueos RN-21.2 y RN-21.3). */
  @Post(':miembro_id/revocacion')
  @HttpCode(200)
  async revocar(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Param('miembro_id') miembroId: string,
  ): Promise<{ miembro: MiembroDto }> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(miembroId)) noEncontrado();
    try {
      return await this.revocarMiembro.ejecutar({ institucionId, usuarioId: req.autenticado.id, miembroId });
    } catch (e) {
      mapearError(e);
    }
  }

  /** A6: cambiar rol de un miembro activo. */
  @Patch(':miembro_id')
  async cambiarRol(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Param('miembro_id') miembroId: string,
    @Body(new ZodValidationPipe(rolSchema)) body: RolBody,
  ): Promise<{ miembro: MiembroDto }> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(miembroId)) noEncontrado();
    try {
      return await this.cambiarRolMiembro.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        miembroId,
        rol: body.rol,
      });
    } catch (e) {
      mapearError(e);
    }
  }

  /** A7: rehabilitar un miembro revocado (vuelve a invitado, decisión V8). */
  @Post(':miembro_id/rehabilitacion')
  @HttpCode(200)
  async rehabilitar(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Param('miembro_id') miembroId: string,
    @Body(new ZodValidationPipe(rolSchema)) body: RolBody,
  ): Promise<{ miembro: MiembroDto }> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(miembroId)) noEncontrado();
    try {
      return await this.rehabilitarMiembro.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        miembroId,
        rol: body.rol,
      });
    } catch (e) {
      mapearError(e);
    }
  }
}
