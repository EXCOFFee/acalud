import { Controller, Get, Req, UseGuards, Query, Param, UnauthorizedException, HttpException } from '@nestjs/common';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { VerHistorialSesiones } from '../../application/ver-historial-sesiones';
import { VerMisJuegosAsignados } from '../../application/ver-mis-juegos-asignados';
import {
  type ListadoSesionesQuery,
  listadoSesionesQuerySchema,
} from './docentes.esquemas';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { DocenteNoVinculado, JuegoNoAsignado, SesionNoEncontrada } from '../../domain/errores';

function mapearErrorLocal(error: unknown): never {
  if (error instanceof DocenteNoVinculado) {
    throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422);
  }
  // CU-29 A7.3: 403 (no 404) — el juego existe y el docente lo eligió de su lista; lo que falta
  // es la asignación. title = mensaje de A7.3; detail = mensaje para el usuario de A7.4.
  if (error instanceof JuegoNoAsignado) {
    throw new HttpException({ title: 'No tenés asignado este producto', detail: error.message }, 403);
  }
  if (error instanceof SesionNoEncontrada) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  throw error;
}

@Controller('docentes/me')
export class DocentesController {
  constructor(
    private readonly verHistorialSesiones: VerHistorialSesiones,
    private readonly verMisJuegosAsignados: VerMisJuegosAsignados
  ) {}

  // CU-29 paso 2 / CU-30: juegos que el docente autenticado tiene asignados.
  @Get('asignaciones')
  @UseGuards(AuthGuard)
  async misAsignaciones(@Req() req: RequestAutenticada) {
    if (!req.autenticado) throw new UnauthorizedException();
    return await this.verMisJuegosAsignados.ejecutar(req.autenticado.id);
  }

  // CU-29 v1 (carga de sesión) retirado: lo reemplaza CU-26 v2 (POST /instituciones/{id}/ludoteca/sesiones).

  // CU-30: Ver Historial de Sesiones Cargadas
  @Get('sesiones-juego')
  @UseGuards(AuthGuard)
  async listarSesiones(
    @Req() req: RequestAutenticada,
    @Query(new ZodValidationPipe(listadoSesionesQuerySchema)) query: ListadoSesionesQuery,
  ) {
    if (!req.autenticado) throw new UnauthorizedException();
    try {
      return await this.verHistorialSesiones.ejecutar(req.autenticado.id, {
        ...(query.producto_id !== undefined && { productoId: query.producto_id }),
        pagina: query.pagina,
        limite: query.limite,
      });
    } catch (error) {
      mapearErrorLocal(error);
    }
  }

  // CU-30 A9: detalle completo de una sesión propia.
  @Get('sesiones-juego/:id')
  @UseGuards(AuthGuard)
  async verDetalleSesion(@Req() req: RequestAutenticada, @Param('id') sesionId: string) {
    if (!req.autenticado) throw new UnauthorizedException();
    try {
      // Un id que no es uuid es una sesión inexistente (404), no un error de PostgreSQL (500).
      if (!UUID_RE.test(sesionId)) throw new SesionNoEncontrada();
      return await this.verHistorialSesiones.detalle(req.autenticado.id, sesionId);
    } catch (error) {
      mapearErrorLocal(error);
    }
  }
}
