import { Body, Controller, Get, HttpCode, HttpException, Param, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { RegistrarDevolucion, RegistrarPrestamo, VerFormularioPrestamo, VerPrestamos } from '../../application/prestamos';
import {
  DocenteSinAccesoActivo,
  ObservacionesDevolucionFaltantes,
  PrestamoYaDevuelto,
  SoloEncargadoRecibeDevoluciones,
  EjemplarIncompleto,
  EjemplarNoDisponibleParaPrestamo,
  PlantelNoVisible,
  PrestamosSuspendidos,
  SoloEncargadoPresta,
} from '../../domain/errores';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PROBLEMA_EJEMPLAR_INCOMPLETO = 'urn:acalud:problema:ejemplar-incompleto';
export const PROBLEMA_EJEMPLAR_NO_DISPONIBLE = 'urn:acalud:problema:ejemplar-no-disponible';

/** Pasos 4–5 (A6, RN-02): ejemplar, docente y curso obligatorios; el curso, sin datos de alumnos. */
const prestamoSchema = z.object({
  ejemplar_id: z.string({ message: 'Elegí el ejemplar a entregar.' }).uuid('Elegí el ejemplar a entregar.'),
  docente_miembro_id: z.string({ message: 'Elegí el docente que retira el juego.' }).uuid('Elegí el docente que retira el juego.'),
  curso: z
    .string({ message: 'Ingresá el curso o la división.' })
    .trim()
    .min(1, 'Ingresá el curso o la división.')
    .max(80, 'El curso o la división admite hasta 80 caracteres.'),
  confirmar_incompleto: z.boolean().default(false), // A2
});

/** CU-24 paso 3 / A6: filtros del listado. */
const listaSchema = z.object({
  estado: z.enum(['abiertos', 'cerrados']).default('abiertos'),
  docente_miembro_id: z.string().uuid().optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

/** CU-24 pasos 5–7: condición constatada, observaciones y recordatorio opcional. */
const devolucionSchema = z.object({
  condicion: z.enum(['intact', 'incomplete', 'damaged'], { message: 'Elegí el estado de conservación al reingreso.' }),
  notas: z.string().trim().max(2000).nullish(),
  recordar_sesion: z.boolean().default(false),
});

export const PROBLEMA_PRESTAMO_YA_DEVUELTO = 'urn:acalud:problema:prestamo-ya-devuelto';

function mapearError(error: unknown): never {
  if (error instanceof SoloEncargadoRecibeDevoluciones) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403); // CU-24 A1
  if (error instanceof PrestamoYaDevuelto) {
    throw new HttpException({ type: PROBLEMA_PRESTAMO_YA_DEVUELTO, title: 'Préstamo ya devuelto', detail: error.message }, 409); // CU-24 A3
  }
  if (error instanceof ObservacionesDevolucionFaltantes) throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422); // CU-24 A4
  if (error instanceof PlantelNoVisible) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof SoloEncargadoPresta) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403); // A1
  if (error instanceof PrestamosSuspendidos) throw new HttpException({ title: 'Préstamos suspendidos', detail: error.message }, 409); // A1
  if (error instanceof EjemplarIncompleto) {
    throw new HttpException({ type: PROBLEMA_EJEMPLAR_INCOMPLETO, title: 'Ejemplar incompleto', detail: error.message }, 409); // A2
  }
  if (error instanceof EjemplarNoDisponibleParaPrestamo) {
    throw new HttpException({ type: PROBLEMA_EJEMPLAR_NO_DISPONIBLE, title: 'Ejemplar no disponible', detail: error.message }, 409); // A3
  }
  if (error instanceof DocenteSinAccesoActivo) throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422); // A4
  throw error;
}

/** CU-23 (v2) · Registrar Préstamo Físico de Ejemplar (Encargado). */
@Controller('instituciones')
@UseGuards(AuthGuard)
export class PrestamosController {
  constructor(
    private readonly formulario: VerFormularioPrestamo,
    private readonly registrar: RegistrarPrestamo,
    private readonly lista: VerPrestamos,
    private readonly devolver: RegistrarDevolucion,
  ) {}

  /** Pasos 1–3: ejemplares en estantería y docentes activos. */
  @Get(':institucion_id/ludoteca/prestamos/formulario')
  async verFormulario(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const f = await this.formulario.ejecutar({ institucionId, usuarioId: req.autenticado.id });
      return {
        estado_suscripcion: f.estadoSuscripcion,
        prestamos_habilitados: f.prestamosHabilitados,
        ejemplares: f.ejemplares.map((e) => ({ id: e.id, codigo: e.codigo, producto_id: e.productoId, titulo: e.titulo, condicion: e.condicion, ultima_nota: e.ultimaNota })),
        docentes: f.docentes.map((d) => ({ miembro_id: d.miembroId, nombre: d.nombre, email: d.email, rol: d.rol })),
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Pasos 4–10 (A1–A4): "Confirmar Salida Física". */
  @Post(':institucion_id/ludoteca/prestamos')
  @HttpCode(201)
  async registrarPrestamo(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Body(new ZodValidationPipe(prestamoSchema)) b: z.infer<typeof prestamoSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const r = await this.registrar.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        ejemplarId: b.ejemplar_id,
        docenteMiembroId: b.docente_miembro_id,
        curso: b.curso,
        confirmarIncompleto: b.confirmar_incompleto,
      });
      return { prestamo_id: r.prestamoId, titulo: r.titulo, codigo: r.codigo, docente: r.docente, curso: r.curso };
    } catch (e) {
      mapearError(e);
    }
  }

  /** CU-23 paso 10 / CU-24 pasos 1–3 y A6: préstamos abiertos o historial, con filtros y sesiones cargadas. */
  @Get(':institucion_id/ludoteca/prestamos')
  async verPrestamos(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Query(new ZodValidationPipe(listaSchema)) q: z.infer<typeof listaSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const l = await this.lista.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        filtro: { estado: q.estado, docenteMiembroId: q.docente_miembro_id ?? null, q: q.q ?? null },
      });
      return {
        prestamos: l.map((p) => ({
          id: p.id,
          ejemplar_id: p.ejemplarId,
          codigo: p.codigo,
          titulo: p.titulo,
          docente: p.docente,
          docente_miembro_id: p.docenteMiembroId,
          curso: p.curso,
          desde: p.desde.toISOString(),
          sesiones: p.sesiones,
          devuelto_en: p.devueltoEn?.toISOString() ?? null,
          condicion_devolucion: p.condicionDevolucion,
          notas_devolucion: p.notasDevolucion,
        })),
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** CU-24 pasos 4–11 (A1–A4): "Confirmar Devolución Física". */
  @Post(':institucion_id/ludoteca/prestamos/:prestamo_id/devolucion')
  @HttpCode(200)
  async registrarDevolucion(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Param('prestamo_id') prestamoId: string,
    @Body(new ZodValidationPipe(devolucionSchema)) b: z.infer<typeof devolucionSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(prestamoId)) mapearError(new PlantelNoVisible());
    try {
      const r = await this.devolver.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        prestamoId,
        condicion: b.condicion,
        notas: b.notas ?? null,
        recordarSesion: b.recordar_sesion,
      });
      return { titulo: r.titulo, codigo: r.codigo, ejemplar_id: r.ejemplarId, condicion: r.condicion, notas: r.notas };
    } catch (e) {
      mapearError(e);
    }
  }
}
