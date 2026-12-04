import { Body, Controller, Get, HttpCode, HttpException, Param, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { PublicarVersionPi, VerCuestionarioPi, VerVersionPi } from '../../application/cuestionario-pi';
import { TIPOS_CAMPO_PI } from '../../domain/cuestionario-pi';
import {
  CampoPiProhibido,
  PlantelNoVisible,
  PlantillaPiInvalida,
  SoloEncargadoParametrizaPi,
  VersionPiDesactualizada,
  VersionPiNoEncontrada,
} from '../../domain/errores';
import type { CampoPi, VersionPi } from '../../domain/ports/cuestionario-pi.repository';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PROBLEMA_CAMPO_PI_PROHIBIDO = 'urn:acalud:problema:campo-pi-prohibido';
export const PROBLEMA_PLANTILLA_PI_INVALIDA = 'urn:acalud:problema:plantilla-pi-invalida';
export const PROBLEMA_VERSION_PI_DESACTUALIZADA = 'urn:acalud:problema:version-pi-desactualizada';

/**
 * Forma del pedido. Las reglas de contenido (títulos, claves, opciones, declaración) las valida el
 * dominio para devolver TODOS los errores marcados por campo (A5), no solo el primero.
 */
const publicarSchema = z.object({
  version_base: z.number().int().min(1).nullable(),
  titulo: z.string().max(400),
  campos: z
    .array(
      z.object({
        clave: z.string().max(120),
        etiqueta: z.string().max(400),
        tipo: z.enum(TIPOS_CAMPO_PI as [string, ...string[]], { message: 'Elegí el tipo de dato de cada campo.' }),
        opciones: z.array(z.string().max(200)).max(30).nullish(),
        obligatorio: z.boolean(),
      }),
    )
    .max(40, 'El cuestionario admite hasta 40 campos.'),
  declaracion_privacidad: z.boolean(),
  solo_nucleo: z.boolean().default(false),
});

function mapearError(error: unknown): never {
  if (error instanceof SoloEncargadoParametrizaPi) throw new HttpException({ title: 'Sin permiso', detail: error.message }, 403); // A1
  if (error instanceof PlantelNoVisible || error instanceof VersionPiNoEncontrada) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof CampoPiProhibido) {
    throw new HttpException(
      { type: PROBLEMA_CAMPO_PI_PROHIBIDO, title: 'Campo prohibido', detail: error.message, errores: error.campos.map((campo) => ({ campo, mensaje: error.message })) },
      422,
    ); // A4
  }
  if (error instanceof PlantillaPiInvalida) {
    throw new HttpException({ type: PROBLEMA_PLANTILLA_PI_INVALIDA, title: 'Cuestionario inválido', detail: error.message, errores: error.errores }, 422); // A5
  }
  if (error instanceof VersionPiDesactualizada) {
    throw new HttpException({ type: PROBLEMA_VERSION_PI_DESACTUALIZADA, title: 'Versión desactualizada', detail: error.message }, 409); // A7
  }
  throw error;
}

const campoDto = (c: CampoPi) => ({ clave: c.clave, etiqueta: c.etiqueta, tipo: c.tipo, opciones: c.opciones, obligatorio: c.obligatorio });
const versionDto = (v: VersionPi) => ({
  id: v.id,
  version: v.version,
  titulo: v.titulo,
  activa: v.activa,
  creada_en: v.creadaEn.toISOString(),
  autor: v.autor,
  sesiones: v.sesiones,
  cantidad_campos: v.cantidadCampos,
});

/** CU-25 (v2) · Parametrizar el Cuestionario de Seguimiento del PI (Encargado). */
@Controller('instituciones')
@UseGuards(AuthGuard)
export class CuestionarioPiController {
  constructor(
    private readonly ver: VerCuestionarioPi,
    private readonly verVersion: VerVersionPi,
    private readonly publicar: PublicarVersionPi,
  ) {}

  /** Pasos 1–4 (A1, A2, A6): plantilla vigente, historial y sugeridas. */
  @Get(':institucion_id/cuestionario-pi')
  async verCuestionario(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const v = await this.ver.ejecutar({ institucionId, usuarioId: req.autenticado.id });
      return {
        activa: v.activa === null ? null : { ...versionDto(v.activa), campos: v.activa.campos.map(campoDto) },
        versiones: v.versiones.map(versionDto),
        sugeridas: v.sugeridas.map((s) => ({ nivel: s.nivel, titulo: s.titulo, campos: s.campos.map(campoDto) })),
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /** A6: una versión (solo lectura). */
  @Get(':institucion_id/cuestionario-pi/versiones/:plantilla_id')
  async verUnaVersion(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string, @Param('plantilla_id') plantillaId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(plantillaId)) mapearError(new VersionPiNoEncontrada());
    try {
      const v = await this.verVersion.ejecutar({ institucionId, usuarioId: req.autenticado.id, plantillaId });
      return { ...versionDto(v), campos: v.campos.map(campoDto) };
    } catch (e) {
      mapearError(e);
    }
  }

  /** Pasos 8–11 (A3, A4, A5, A7): "Publicar Nueva Versión". */
  @Post(':institucion_id/cuestionario-pi/versiones')
  @HttpCode(201)
  async publicarVersion(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Body(new ZodValidationPipe(publicarSchema)) b: z.infer<typeof publicarSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const r = await this.publicar.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        versionBase: b.version_base,
        titulo: b.titulo,
        campos: b.campos.map((c) => ({ ...c, tipo: c.tipo as CampoPi['tipo'] })),
        declaracionPrivacidad: b.declaracion_privacidad,
        soloNucleo: b.solo_nucleo,
      });
      return { plantilla_id: r.plantillaId, version: r.version };
    } catch (e) {
      mapearError(e);
    }
  }
}
