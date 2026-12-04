import { Body, Controller, Get, Headers, HttpCode, HttpException, Param, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { RegistrarSesionAulica, VerDetalleMiSesion, VerFormularioSesion, VerMisSesiones } from '../../application/sesiones-aulicas';
import {
  CargaSesionesCerrada,
  CuestionarioSesionInvalido,
  MembresiaNoActiva,
  PlantelNoVisible,
  PrestamoNoPropio,
  RangoFechasInvertido,
  SesionDeOtroDocente,
  SesionInexistente,
  SesionInvalida,
  SinPrestamosParaSesion,
} from '../../domain/errores';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PROBLEMA_SIN_PRESTAMOS = 'urn:acalud:problema:sin-prestamos';
export const PROBLEMA_SESIONES_CERRADAS = 'urn:acalud:problema:sesiones-cerradas';
export const PROBLEMA_SESION_INVALIDA = 'urn:acalud:problema:sesion-invalida';

const valor = z.union([z.number(), z.string().max(2000), z.boolean(), z.array(z.string().max(200)).max(30), z.null()]);

/** Forma del pedido; los rangos y la obligatoriedad los valida el dominio (A3, todos juntos). */
const sesionSchema = z.object({
  prestamo_id: z.string().uuid('Elegí el préstamo o juego utilizado.'),
  plantilla_id: z.string().uuid(),
  fecha: z.string().max(10),
  curso: z.string().max(200),
  alumnos: z.number(),
  duracion: z.number(),
  satisfaccion: z.number(),
  respuestas: z.array(z.object({ campo_id: z.string().uuid(), valor })).max(60).default([]),
});

/** CU-27 pasos 3–4: filtros y paginado. */
const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Usá fechas con el formato AAAA-MM-DD.');
const historialSchema = z.object({
  desde: FECHA.optional(),
  hasta: FECHA.optional(),
  producto_id: z.string().uuid().optional(),
  curso: z.string().trim().min(1).max(80).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
});

function mapearError(error: unknown): never {
  if (error instanceof SesionDeOtroDocente) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403); // CU-27 A1
  if (error instanceof SesionInexistente) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof RangoFechasInvertido) throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422); // CU-27 A3
  if (error instanceof PlantelNoVisible) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof MembresiaNoActiva) throw new HttpException({ title: 'Sin acceso', detail: error.message }, 403); // A1
  if (error instanceof SinPrestamosParaSesion) throw new HttpException({ type: PROBLEMA_SIN_PRESTAMOS, title: 'Sin préstamos', detail: error.message }, 409); // A1
  if (error instanceof PrestamoNoPropio) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403); // RN-26.1
  if (error instanceof CargaSesionesCerrada) throw new HttpException({ type: PROBLEMA_SESIONES_CERRADAS, title: 'Suscripción cerrada', detail: error.message }, 409); // A6
  if (error instanceof CuestionarioSesionInvalido) throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422);
  if (error instanceof SesionInvalida) {
    throw new HttpException({ type: PROBLEMA_SESION_INVALIDA, title: 'Sesión inválida', detail: error.message, errores: error.errores }, 422); // A3
  }
  throw error;
}

/** CU-26 (v2) · Cargar Sesión Áulica de Uso (docente o encargado en rol áulico). */
@Controller('instituciones')
@UseGuards(AuthGuard)
export class SesionesAulicasController {
  constructor(
    private readonly formulario: VerFormularioSesion,
    private readonly registrar: RegistrarSesionAulica,
    private readonly historial: VerMisSesiones,
    private readonly detalleSesion: VerDetalleMiSesion,
  ) {}

  /** CU-27 pasos 1–4 (A1–A5): mis sesiones en esta escuela, con resumen recalculado por los filtros. */
  @Get(':institucion_id/ludoteca/sesiones')
  async misSesiones(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Query(new ZodValidationPipe(historialSchema)) q: z.infer<typeof historialSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const v = await this.historial.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        filtro: { desde: q.desde ?? null, hasta: q.hasta ?? null, productoId: q.producto_id ?? null, curso: q.curso ?? null, pagina: q.pagina, limite: q.limite },
      });
      return {
        resumen: { total: v.resumen.total, juegos: v.resumen.juegos, satisfaccion_promedio: v.resumen.satisfaccionPromedio },
        items: v.items.map((x) => ({
          id: x.id,
          fecha: x.fecha,
          producto_id: x.productoId,
          titulo: x.titulo,
          curso: x.curso,
          alumnos: x.alumnos,
          duracion: x.duracion,
          satisfaccion: x.satisfaccion,
          version: x.version,
        })),
        pagina: q.pagina,
        total_paginas: Math.max(1, Math.ceil(v.resumen.total / q.limite)),
        juegos: v.juegos,
        carga_habilitada: v.cargaHabilitada,
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Pasos 1–4 (A1, A2, A6). */
  @Get(':institucion_id/ludoteca/sesiones/formulario')
  async verFormulario(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const f = await this.formulario.ejecutar({ institucionId, usuarioId: req.autenticado.id });
      return {
        prestamos: f.prestamos.map((p) => ({
          id: p.id,
          titulo: p.titulo,
          codigo: p.codigo,
          curso: p.curso,
          desde: p.desde.toISOString(),
          devuelto_en: p.devueltoEn?.toISOString() ?? null,
          sesiones: p.sesiones,
          habilitado: p.habilitado,
        })),
        plantilla: {
          id: f.plantilla.id,
          version: f.plantilla.version,
          titulo: f.plantilla.titulo,
          campos: f.plantilla.campos.map((c) => ({ id: c.id, etiqueta: c.etiqueta, tipo: c.tipo, opciones: c.opciones, obligatorio: c.obligatorio })),
        },
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Pasos 5–9 (A3, A5, A6, A7). `Idempotency-Key` (uuid): un reintento devuelve la misma sesión. */
  @Post(':institucion_id/ludoteca/sesiones')
  @HttpCode(201)
  async guardar(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Headers('idempotency-key') clave: string | undefined,
    @Body(new ZodValidationPipe(sesionSchema)) b: z.infer<typeof sesionSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    if (clave !== undefined && !UUID_RE.test(clave)) throw new HttpException({ title: 'Dato inválido', detail: 'El encabezado Idempotency-Key debe ser un UUID.' }, 422);
    try {
      const r = await this.registrar.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        prestamoId: b.prestamo_id,
        plantillaId: b.plantilla_id,
        nucleo: { fecha: b.fecha, curso: b.curso, alumnos: b.alumnos, duracion: b.duracion, satisfaccion: b.satisfaccion },
        respuestas: b.respuestas.map((x) => ({ campoId: x.campo_id, valor: x.valor })),
        clave: clave?.toLowerCase() ?? null,
      });
      return { sesion_id: r.sesionId, version_actualizada: r.versionActualizada, repetida: r.repetida };
    } catch (e) {
      mapearError(e);
    }
  }

  // Después de 'sesiones/formulario': si no, "formulario" se tomaría como :sesion_id.
  /** CU-27 pasos 5–7 (A1): detalle con la versión exacta del cuestionario (RN-05). */
  @Get(':institucion_id/ludoteca/sesiones/:sesion_id')
  async verDetalle(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string, @Param('sesion_id') sesionId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    if (!UUID_RE.test(sesionId)) mapearError(new SesionInexistente());
    try {
      const d = await this.detalleSesion.ejecutar({ institucionId, usuarioId: req.autenticado.id, sesionId });
      return {
        id: d.id,
        fecha: d.fecha,
        titulo: d.titulo,
        curso: d.curso,
        alumnos: d.alumnos,
        duracion: d.duracion,
        satisfaccion: d.satisfaccion,
        prestamo: {
          codigo: d.prestamo.codigo,
          desde: d.prestamo.desde.toISOString(),
          devuelto_en: d.prestamo.devueltoEn?.toISOString() ?? null,
          condicion_devolucion: d.prestamo.condicionDevolucion,
        },
        plantilla: d.plantilla,
        respuestas: d.respuestas,
      };
    } catch (e) {
      mapearError(e);
    }
  }
}
