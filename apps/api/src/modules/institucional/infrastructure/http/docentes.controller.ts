import { Controller, Get, Req, UseGuards, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { VerMisJuegosAsignados } from '../../application/ver-mis-juegos-asignados';

/**
 * v1 · Juegos asignados al docente (modelo de licencias, pasa a Fase 2). La carga (CU-29 v1) y el
 * historial (CU-30 v1) de sesiones se retiraron: los reemplazan CU-26 y CU-27 v2 en
 * /instituciones/{id}/ludoteca/sesiones.
 */
@Controller('docentes/me')
export class DocentesController {
  constructor(private readonly verMisJuegosAsignados: VerMisJuegosAsignados) {}

  @Get('asignaciones')
  @UseGuards(AuthGuard)
  async misAsignaciones(@Req() req: RequestAutenticada) {
    if (!req.autenticado) throw new UnauthorizedException();
    return await this.verMisJuegosAsignados.ejecutar(req.autenticado.id);
  }
}
