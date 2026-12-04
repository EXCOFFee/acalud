import { Controller, Get, HttpException, Param, Query, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { VerDashboardPi, VerSesionDashboard } from '../../application/dashboard-pi';
import { ExportarReportePi } from '../../application/exportar-reporte-pi';
import {
  DashboardSoloEncargado,
  ExportarSoloEncargado,
  FalloGeneracionReporte,
  PlantelNoVisible,
  RangoFechasInvertido,
  ReportePiSinDatos,
  SesionInexistente,
  VersionPiNoEncontrada,
  VolumenExportacionExcedido,
} from '../../domain/errores';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PROBLEMA_DASHBOARD_SOLO_ENCARGADO = 'urn:acalud:problema:dashboard-solo-encargado';
export const PROBLEMA_REPORTE_SIN_DATOS = 'urn:acalud:problema:reporte-sin-datos';
export const PROBLEMA_REPORTE_DEMASIADO_GRANDE = 'urn:acalud:problema:reporte-demasiado-grande';

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Usá fechas con el formato AAAA-MM-DD.');
/** Sección 1 (paso 5): filtros combinados + orden y página de la tabla. */
export const dashboardSchema = z.object({
  suscripcion_id: z.string().uuid().optional(),
  desde: FECHA.optional(),
  hasta: FECHA.optional(),
  nivel_id: z.string().uuid().optional(),
  producto_id: z.string().uuid().optional(),
  docente_miembro_id: z.string().uuid().optional(),
  plantilla_id: z.string().uuid().optional(),
  orden: z.enum(['fecha', 'satisfaccion', 'alumnos', 'duracion']).default('fecha'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
});

/** CU-29: mismos filtros que CU-28 (RN-28.2) + formato y anexo de observaciones (paso 2). */
const exportarSchema = dashboardSchema.omit({ orden: true, dir: true, pagina: true, limite: true }).extend({
  formato: z.enum(['pdf', 'xlsx'], { message: 'Elegí el formato: PDF o Excel.' }),
  observaciones: z.enum(['true', 'false']).default('false'),
});

function mapearError(error: unknown): never {
  if (error instanceof ExportarSoloEncargado) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403); // CU-29 A1
  if (error instanceof ReportePiSinDatos) throw new HttpException({ type: PROBLEMA_REPORTE_SIN_DATOS, title: 'Sin datos', detail: error.message }, 409); // CU-29 A2
  if (error instanceof VolumenExportacionExcedido) {
    throw new HttpException({ type: PROBLEMA_REPORTE_DEMASIADO_GRANDE, title: 'Reporte demasiado grande', detail: error.message }, 422); // CU-29 A3
  }
  if (error instanceof FalloGeneracionReporte) throw new HttpException({ title: 'Error al generar', detail: error.message }, 500); // CU-29 A5
  if (error instanceof DashboardSoloEncargado) {
    throw new HttpException({ type: PROBLEMA_DASHBOARD_SOLO_ENCARGADO, title: 'Sin permiso', detail: error.message }, 403); // A1
  }
  if (error instanceof PlantelNoVisible || error instanceof SesionInexistente || error instanceof VersionPiNoEncontrada) {
    throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  }
  if (error instanceof RangoFechasInvertido) throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422); // A3
  throw error;
}

/** CU-28 (v2) · Dashboard y Reportes del PI (Encargado). */
@Controller('instituciones')
@UseGuards(AuthGuard)
export class DashboardPiController {
  constructor(
    private readonly dashboard: VerDashboardPi,
    private readonly sesion: VerSesionDashboard,
    private readonly exportar: ExportarReportePi,
  ) {}

  /** CU-29 pasos 5–8: descarga directa (RNF-02: nada queda en una URL pública). */
  @Get(':institucion_id/ludoteca/dashboard/exportar')
  async exportarReporte(
    @Req() req: RequestAutenticada,
    @Res() res: Response,
    @Param('institucion_id') institucionId: string,
    @Query(new ZodValidationPipe(exportarSchema)) q: z.infer<typeof exportarSchema>,
  ): Promise<void> {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const r = await this.exportar.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        suscripcionId: q.suscripcion_id ?? null,
        desde: q.desde ?? null,
        hasta: q.hasta ?? null,
        nivelId: q.nivel_id ?? null,
        productoId: q.producto_id ?? null,
        docenteMiembroId: q.docente_miembro_id ?? null,
        plantillaId: q.plantilla_id ?? null,
        formato: q.formato,
        incluirObservaciones: q.observaciones === 'true',
      });
      res
        .set('Content-Type', r.contentType)
        .set('Content-Disposition', `attachment; filename="${r.nombre}"`)
        .set('Cache-Control', 'no-store')
        .send(r.buffer);
    } catch (e) {
      mapearError(e);
    }
  }

  @Get(':institucion_id/ludoteca/dashboard')
  async ver(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string, @Query(new ZodValidationPipe(dashboardSchema)) q: z.infer<typeof dashboardSchema>) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const v = await this.dashboard.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        suscripcionId: q.suscripcion_id ?? null,
        desde: q.desde ?? null,
        hasta: q.hasta ?? null,
        nivelId: q.nivel_id ?? null,
        productoId: q.producto_id ?? null,
        docenteMiembroId: q.docente_miembro_id ?? null,
        plantillaId: q.plantilla_id ?? null,
        orden: q.orden,
        ascendente: q.dir === 'asc',
        pagina: q.pagina,
        limite: q.limite,
      });
      const f = v.filtro;
      return {
        filtro:
          f === null
            ? null
            : {
                suscripcion_id: f.suscripcionId,
                desde: f.desde,
                hasta: f.hasta,
                nivel_id: f.nivelId,
                producto_id: f.productoId,
                docente_miembro_id: f.docenteMiembroId,
                plantilla_id: f.plantillaId,
              },
        periodo_finalizado: v.periodoFinalizado,
        opciones: {
          suscripciones: v.opciones.suscripciones.map((s) => ({ id: s.id, estado: s.estado, creada: s.creada.toISOString() })),
          niveles: v.opciones.niveles,
          juegos: v.opciones.juegos,
          docentes: v.opciones.docentes,
          plantillas: v.opciones.plantillas,
        },
        kpis: {
          sesiones: v.kpis.sesiones,
          alumnos: v.kpis.alumnos,
          horas: Math.round((v.kpis.minutos / 60) * 10) / 10,
          satisfaccion_promedio: v.kpis.satisfaccionPromedio,
          docentes: v.kpis.docentes,
          prestamos: v.kpis.prestamos,
          ejemplares: v.kpis.ejemplares,
          rotacion: v.kpis.ejemplares === 0 ? null : Math.round((v.kpis.prestamos / v.kpis.ejemplares) * 100) / 100,
        },
        graficos: {
          evolucion: v.graficos.evolucion,
          juegos: v.graficos.juegos.map((j) => ({ id: j.id, titulo: j.titulo, sesiones: j.sesiones, satisfaccion_promedio: j.satisfaccionPromedio })),
          habilidades: v.graficos.habilidades,
          flota: { condicion: v.graficos.flota.condicion, prestamos_abiertos: v.graficos.flota.prestamosAbiertos, prestamos_devueltos: v.graficos.flota.prestamosDevueltos },
        },
        indicadores: v.indicadores,
        sesiones: v.sesiones,
        total_paginas: v.totalPaginas,
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Sección 5: respuestas completas de una sesión de la escuela. */
  @Get(':institucion_id/ludoteca/dashboard/sesiones/:sesion_id')
  async verSesion(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string, @Param('sesion_id') sesionId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    if (!UUID_RE.test(sesionId)) mapearError(new SesionInexistente());
    try {
      const d = await this.sesion.ejecutar({ institucionId, usuarioId: req.autenticado.id, sesionId });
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
