import { Body, Controller, Get, HttpCode, HttpException, Param, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { CrearSolicitudServicio, VerFormularioSolicitud, VerSolicitudesServicio } from '../../application/solicitudes-servicio';
import {
  CupoJornadasAgotado,
  EjemplarFueraDeEstanteria,
  EjemplarPrestadoNoAdmiteTicket,
  PlantelNoVisible,
  ServicioSinSuscripcionActiva,
  SoloEncargadoSolicitaServicio,
  SolicitudInvalida,
  TicketActivoExistente,
} from '../../domain/errores';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PROBLEMA_EJEMPLAR_PRESTADO = 'urn:acalud:problema:ejemplar-prestado';
export const PROBLEMA_TICKET_EXISTENTE = 'urn:acalud:problema:ticket-existente';
export const PROBLEMA_CUPO_AGOTADO = 'urn:acalud:problema:cupo-jornadas-agotado';
export const PROBLEMA_SOLICITUD_INVALIDA = 'urn:acalud:problema:solicitud-invalida';

/** Forma del pedido; las reglas (15 caracteres, fechas, severidad) las valida el dominio (A6). */
const solicitudSchema = z.object({
  tipo: z.enum(['maintenance', 'replacement', 'special_workshop'], { message: 'Elegí el tipo de solicitud.' }),
  ejemplar_id: z.string().uuid().nullish(),
  severidad: z.enum(['incomplete', 'damaged']).nullish(),
  descripcion: z.string().max(2000, 'La descripción admite hasta 2.000 caracteres.'),
  fecha: z.string().max(10).nullish(),
  confirmar_fuera_de_cupo: z.boolean().default(false),
});

function mapearError(error: unknown): never {
  if (error instanceof SoloEncargadoSolicitaServicio) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403); // A1
  if (error instanceof ServicioSinSuscripcionActiva) throw new HttpException({ title: 'Suscripción no activa', detail: error.message }, 409); // A1
  if (error instanceof PlantelNoVisible) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof EjemplarPrestadoNoAdmiteTicket) throw new HttpException({ type: PROBLEMA_EJEMPLAR_PRESTADO, title: 'Ejemplar prestado', detail: error.message }, 409); // A3
  if (error instanceof EjemplarFueraDeEstanteria) throw new HttpException({ title: 'Ejemplar no disponible', detail: error.message }, 409);
  if (error instanceof TicketActivoExistente) throw new HttpException({ type: PROBLEMA_TICKET_EXISTENTE, title: 'Ticket existente', detail: error.message }, 409); // A4
  if (error instanceof CupoJornadasAgotado) throw new HttpException({ type: PROBLEMA_CUPO_AGOTADO, title: 'Cupo agotado', detail: error.message }, 409); // A5
  if (error instanceof SolicitudInvalida) {
    throw new HttpException({ type: PROBLEMA_SOLICITUD_INVALIDA, title: 'Solicitud inválida', detail: error.message, errores: error.errores }, 422); // A6
  }
  throw error;
}

/** CU-19 (v2) · Soporte y Servicios de Ludoteca (Encargado). */
@Controller('instituciones')
@UseGuards(AuthGuard)
export class SolicitudesServicioController {
  constructor(
    private readonly formulario: VerFormularioSolicitud,
    private readonly crear: CrearSolicitudServicio,
    private readonly listado: VerSolicitudesServicio,
  ) {}

  /** Pasos 1–5 (A1, A2): tipos, ejemplares y cupo de jornadas. */
  @Get(':institucion_id/ludoteca/servicios/formulario')
  async verFormulario(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const f = await this.formulario.ejecutar({ institucionId, usuarioId: req.autenticado.id });
      return {
        estado_suscripcion: f.estadoSuscripcion,
        habilitado: f.habilitado,
        ejemplares: f.ejemplares.map((e) => ({
          id: e.id,
          codigo: e.codigo,
          titulo: e.titulo,
          condicion: e.condicion,
          ubicacion: e.ubicacion,
          ticket_activo: e.ticketActivo,
        })),
        cupo: f.cupo,
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Paso 12 / A4: solicitudes de la escuela, las más recientes primero. */
  @Get(':institucion_id/ludoteca/servicios')
  async verListado(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const l = await this.listado.ejecutar({ institucionId, usuarioId: req.autenticado.id });
      return {
        solicitudes: l.map((t) => ({
          id: t.id,
          numero: t.numero,
          tipo: t.tipo,
          estado: t.estado,
          descripcion: t.descripcion,
          fecha: t.fecha,
          fuera_de_cupo: t.fueraDeCupo,
          ejemplar: t.ejemplar,
          notas_resolucion: t.notasResolucion,
          creada: t.creado.toISOString(),
        })),
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Pasos 7–12 (A1–A7): "Enviar Solicitud". */
  @Post(':institucion_id/ludoteca/servicios')
  @HttpCode(201)
  async enviar(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string, @Body(new ZodValidationPipe(solicitudSchema)) b: z.infer<typeof solicitudSchema>) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const r = await this.crear.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        tipo: b.tipo,
        ejemplarId: b.tipo === 'special_workshop' ? null : (b.ejemplar_id ?? null),
        severidad: b.tipo === 'maintenance' ? (b.severidad ?? null) : null,
        descripcion: b.descripcion,
        fecha: b.fecha ? b.fecha : null,
        confirmarFueraDeCupo: b.confirmar_fuera_de_cupo,
      });
      return { numero: r.numero };
    } catch (e) {
      mapearError(e);
    }
  }
}
