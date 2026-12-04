import { Body, Controller, Get, HttpCode, HttpException, Param, ParseUUIDPipe, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { CerrarSuscripcionConActa, CoordinarRetiro, VerificarItemActa, VerRecupero, VerRecuperos } from '../../application/admin-recuperos';
import { ActaIncompleta } from '../../domain/errores';
import type { FilaRecupero } from '../../domain/ports/admin-recuperos.repository';
import { mapearErrorTickets } from './admin-tickets.controller';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
export const PROBLEMA_ACTA_INCOMPLETA = 'urn:acalud:problema:acta-incompleta';

const listaSchema = z.object({
  estado: z.enum(['open', 'scheduled', 'in_progress', 'resolved', 'closed']).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(100).default(20),
});
const fechaSchema = z.object({ fecha: z.string({ message: 'Ingresá la fecha del retiro.' }).regex(FECHA_RE, 'Fecha inválida (AAAA-MM-DD).') });
const verificacionSchema = z.object({
  condicion: z.enum(['intact', 'incomplete', 'damaged', 'missing'], { message: 'Elegí el estado en que llegó el ejemplar.' }),
  cargo: z
    .number()
    .min(0, 'El cargo no puede ser negativo.')
    .max(9_999_999_999.99)
    .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'El cargo admite como máximo dos decimales.')
    .default(0),
  notas: z.string().trim().max(2000).nullish(),
});

const aJson = (f: FilaRecupero) => ({
  ticket_id: f.ticketId,
  suscripcion_id: f.suscripcionId,
  institucion: f.institucion,
  estado_ticket: f.estadoTicket,
  estado_suscripcion: f.estadoSuscripcion,
  fecha_retiro: f.fechaRetiro,
  verificados: f.verificados,
  total: f.total,
});

function mapearError(error: unknown): never {
  if (error instanceof ActaIncompleta) {
    throw new HttpException({ type: PROBLEMA_ACTA_INCOMPLETA, title: 'Acta incompleta', detail: error.message }, 409); // RN-11
  }
  mapearErrorTickets(error);
}

/** CU-34 (v2) A5 · Recuperos y cierres (Acta de Recupero, RN-11). Solo admin. */
@Controller('admin/recuperos')
@UseGuards(AuthGuard, AdminGuard)
export class AdminRecuperosController {
  constructor(
    private readonly lista: VerRecuperos,
    private readonly detalle: VerRecupero,
    private readonly coordinar: CoordinarRetiro,
    private readonly verificar: VerificarItemActa,
    private readonly cerrar: CerrarSuscripcionConActa,
  ) {}

  @Get()
  async listar(@Query(new ZodValidationPipe(listaSchema)) q: z.infer<typeof listaSchema>) {
    const { filas, total } = await this.lista.ejecutar({ estado: q.estado ?? null, pagina: q.pagina, tamanio: q.tamanio });
    return { datos: filas.map(aJson), paginacion: { pagina: q.pagina, tamanio: q.tamanio, total } };
  }

  @Get(':id')
  async ver(@Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    try {
      const d = await this.detalle.ejecutar(id);
      return {
        ...aJson(d),
        numero_presupuesto: d.numeroPresupuesto,
        ejemplares_vinculados: d.ejemplaresVinculados,
        items: d.items.map((i) => ({
          id: i.id,
          ejemplar_id: i.ejemplarId,
          codigo: i.codigo,
          titulo: i.titulo,
          condicion_recibida: i.condicionRecibida,
          cargo: i.cargo,
          notas: i.notas,
          verificado_en: i.verificadoEn?.toISOString() ?? null,
        })),
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** A5: coordinar el retiro (fecha, ticket en curso, suscripción retrieving). */
  @Post(':id/coordinacion')
  @HttpCode(204)
  async coordinacion(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body(new ZodValidationPipe(fechaSchema)) b: z.infer<typeof fechaSchema>,
  ): Promise<void> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      await this.coordinar.ejecutar({ ticketId: id, adminId: req.autenticado.id, fecha: b.fecha });
    } catch (e) {
      mapearError(e);
    }
  }

  /** A5: verificar un ejemplar del acta. */
  @Post(':id/items/:item_id')
  @HttpCode(204)
  async verificarItem(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Param('item_id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) itemId: string,
    @Body(new ZodValidationPipe(verificacionSchema)) b: z.infer<typeof verificacionSchema>,
  ): Promise<void> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      await this.verificar.ejecutar({ ticketId: id, itemId, adminId: req.autenticado.id, condicion: b.condicion, cargo: b.cargo, notas: b.notas || null });
    } catch (e) {
      mapearError(e);
    }
  }

  /** A5: "Emitir Acta y Cerrar Suscripción". */
  @Post(':id/cierre')
  @HttpCode(200)
  async cierre(@Req() req: RequestAutenticada, @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      const r = await this.cerrar.ejecutar({ ticketId: id, adminId: req.autenticado.id });
      return { ejemplares: r.ejemplares, cargo_total: r.cargoTotal };
    } catch (e) {
      mapearError(e);
    }
  }
}
