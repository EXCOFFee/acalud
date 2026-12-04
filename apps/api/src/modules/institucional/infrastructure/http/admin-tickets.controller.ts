import { Body, Controller, Get, HttpCode, HttpException, Param, ParseUUIDPipe, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import {
  AgendarTicket,
  AsignarEjemplarDeReemplazo,
  IniciarTicket,
  ReingresarEjemplarReparado,
  ResolverTicket,
  RetirarEjemplarAMantenimiento,
  VerTicketAdmin,
  VerTicketsAdmin,
} from '../../application/admin-tickets';
import { OperacionDeTicketInvalida, TicketNoEncontrado } from '../../domain/errores';
import type { FilaTicket } from '../../domain/ports/admin-tickets.repository';

const TIPOS = ['maintenance', 'replacement', 'special_workshop', 'retrieval'] as const;
const ESTADOS = ['open', 'scheduled', 'in_progress', 'resolved', 'closed'] as const;
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

const listaSchema = z.object({
  tipo: z.enum(TIPOS).optional(),
  estado: z.enum(ESTADOS).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(100).default(20),
});
const agendaSchema = z.object({ fecha: z.string({ message: 'Ingresá la fecha.' }).regex(FECHA_RE, 'Fecha inválida (AAAA-MM-DD).') });
const reemplazoSchema = z.object({ ejemplar_id: z.string({ message: 'Elegí el ejemplar de reemplazo.' }).uuid('Elegí el ejemplar de reemplazo.') });
const resolucionSchema = z.object({
  estado: z.enum(['resolved', 'closed']),
  notas: z.string({ message: 'Ingresá las notas de resolución.' }).trim().min(1, 'Ingresá las notas de resolución.').max(4000),
});

export const aTicketJson = (t: FilaTicket) => ({
  id: t.id,
  tipo: t.tipo,
  estado: t.estado,
  institucion: t.institucion,
  suscripcion_id: t.suscripcionId,
  codigo_ejemplar: t.codigoEjemplar,
  titulo_ejemplar: t.tituloEjemplar,
  descripcion: t.descripcion,
  fecha_agendada: t.fechaAgendada,
  fuera_de_cupo: t.fueraDeCupo,
  creado_en: t.creadoEn.toISOString(),
});

export function mapearErrorTickets(error: unknown): never {
  if (error instanceof TicketNoEncontrado) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof OperacionDeTicketInvalida) throw new HttpException({ title: 'Conflicto', detail: error.message }, 409);
  throw error;
}

/** CU-34 (v2) · Tickets de mantenimiento, reposición y jornadas (A3, A4). Solo admin. */
@Controller('admin/tickets')
@UseGuards(AuthGuard, AdminGuard)
export class AdminTicketsController {
  constructor(
    private readonly lista: VerTicketsAdmin,
    private readonly detalle: VerTicketAdmin,
    private readonly agendar: AgendarTicket,
    private readonly iniciar: IniciarTicket,
    private readonly resolver: ResolverTicket,
    private readonly retirar: RetirarEjemplarAMantenimiento,
    private readonly reemplazar: AsignarEjemplarDeReemplazo,
    private readonly reingresar: ReingresarEjemplarReparado,
  ) {}

  @Get()
  async listar(@Query(new ZodValidationPipe(listaSchema)) q: z.infer<typeof listaSchema>) {
    const { filas, total } = await this.lista.ejecutar({
      tipo: q.tipo ?? null,
      estado: q.estado ?? null,
      incluirRecupero: q.tipo === 'retrieval',
      pagina: q.pagina,
      tamanio: q.tamanio,
    });
    return { datos: filas.map(aTicketJson), paginacion: { pagina: q.pagina, tamanio: q.tamanio, total } };
  }

  @Get(':id')
  async ver(@Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    try {
      const t = await this.detalle.ejecutar(id);
      return {
        ...aTicketJson(t),
        notas_resolucion: t.notasResolucion,
        ejemplar: t.ejemplar && {
          id: t.ejemplar.id,
          codigo: t.ejemplar.codigo,
          producto_id: t.ejemplar.productoId,
          titulo: t.ejemplar.titulo,
          ubicacion: t.ejemplar.ubicacion,
          condicion: t.ejemplar.condicion,
          en_la_escuela: t.ejemplar.suscripcionId !== null,
        },
        reemplazos_disponibles: t.reemplazosDisponibles,
      };
    } catch (e) {
      mapearErrorTickets(e);
    }
  }

  /** A3 / A4: agendar (o reprogramar). */
  @Post(':id/agenda')
  @HttpCode(204)
  async agendarTicket(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body(new ZodValidationPipe(agendaSchema)) b: z.infer<typeof agendaSchema>,
  ): Promise<void> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      await this.agendar.ejecutar({ ticketId: id, adminId: req.autenticado.id, fecha: b.fecha });
    } catch (e) {
      mapearErrorTickets(e);
    }
  }

  /** A3: en curso. */
  @Post(':id/en-curso')
  @HttpCode(204)
  async enCurso(@Req() req: RequestAutenticada, @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string): Promise<void> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      await this.iniciar.ejecutar({ ticketId: id, adminId: req.autenticado.id });
    } catch (e) {
      mapearErrorTickets(e);
    }
  }

  /** A3 / A4: resolver o cerrar con notas. */
  @Post(':id/resolucion')
  @HttpCode(204)
  async resolucion(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body(new ZodValidationPipe(resolucionSchema)) b: z.infer<typeof resolucionSchema>,
  ): Promise<void> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      await this.resolver.ejecutar({ ticketId: id, adminId: req.autenticado.id, estado: b.estado, notas: b.notas });
    } catch (e) {
      mapearErrorTickets(e);
    }
  }

  /** A3: retirar de la escuela el ejemplar averiado (pasa a mantenimiento). */
  @Post(':id/retiro-ejemplar')
  @HttpCode(200)
  async retiroEjemplar(@Req() req: RequestAutenticada, @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      return await this.retirar.ejecutar({ ticketId: id, adminId: req.autenticado.id });
    } catch (e) {
      mapearErrorTickets(e);
    }
  }

  /** A3: asignar un ejemplar de reemplazo del mismo juego desde el depósito. */
  @Post(':id/reemplazo')
  @HttpCode(200)
  async reemplazo(
    @Req() req: RequestAutenticada,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string,
    @Body(new ZodValidationPipe(reemplazoSchema)) b: z.infer<typeof reemplazoSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      return await this.reemplazar.ejecutar({ ticketId: id, adminId: req.autenticado.id, ejemplarId: b.ejemplar_id });
    } catch (e) {
      mapearErrorTickets(e);
    }
  }

  /** A3: reingresar a la escuela el ejemplar original reparado. */
  @Post(':id/reingreso')
  @HttpCode(200)
  async reingreso(@Req() req: RequestAutenticada, @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    try {
      return await this.reingresar.ejecutar({ ticketId: id, adminId: req.autenticado.id });
    } catch (e) {
      mapearErrorTickets(e);
    }
  }
}
