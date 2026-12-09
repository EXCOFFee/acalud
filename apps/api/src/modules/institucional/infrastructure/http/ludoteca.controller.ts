import { Controller, Get, HttpException, Param, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { ConsultarEjemplarPorCodigo, VerCatalogoLudoteca, VerFichaLudoteca, VerMisEscuelas } from '../../application/ludoteca';
import { EjemplarNoCorresponde, MembresiaNoActiva, PlantelNoVisible } from '../../domain/errores';
import type { JuegoLudoteca } from '../../domain/ports/ludoteca.repository';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PROBLEMA_INVITACION_PENDIENTE = 'urn:acalud:problema:invitacion-pendiente';
export const PROBLEMA_MIEMBRO_REVOCADO = 'urn:acalud:problema:miembro-revocado';
export const PROBLEMA_EJEMPLAR_NO_CORRESPONDE = 'urn:acalud:problema:ejemplar-no-corresponde';
/** A7: asset_code ACA-[SKU]-[NNNN] (CU-31); se acota el formato antes de tocar la base. */
const CODIGO_RE = /^[A-Za-z0-9][A-Za-z0-9-]{2,59}$/;

/** Paso 5: buscador y filtros rápidos. */
const filtroSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  nivel_id: z.string().uuid().optional(),
  materia_id: z.string().uuid().optional(),
  habilidad_id: z.string().uuid().optional(),
  duracion_max: z.coerce.number().int().min(1).max(1000).optional(),
  jugadores: z.coerce.number().int().min(1).max(100).optional(),
  solo_disponibles: z.enum(['true', 'false']).default('false'),
});

function mapearError(error: unknown): never {
  if (error instanceof EjemplarNoCorresponde) {
    throw new HttpException({ type: PROBLEMA_EJEMPLAR_NO_CORRESPONDE, title: 'Ejemplar no encontrado', detail: error.message }, 404);
  }
  if (error instanceof PlantelNoVisible) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof MembresiaNoActiva) {
    throw new HttpException(
      { type: error.estado === 'invited' ? PROBLEMA_INVITACION_PENDIENTE : PROBLEMA_MIEMBRO_REVOCADO, title: 'Sin acceso', detail: error.message },
      403,
    ); // A1
  }
  throw error;
}

/** RN-01: solo datos pedagógicos y de disponibilidad; nunca precio, stock B2C ni descuentos. */
const aJuegoJson = (j: JuegoLudoteca) => ({
  producto_id: j.productoId,
  titulo: j.titulo,
  editorial: j.editorial,
  imagen_url: j.imagenUrl,
  niveles: j.niveles,
  materias: j.materias,
  habilidades: j.habilidades,
  duracion_minutos: j.duracion,
  edad_min: j.edadMin,
  edad_max: j.edadMax,
  jugadores_min: j.jugadoresMin,
  jugadores_max: j.jugadoresMax,
  disponibles: j.disponibles,
  prestados: j.prestados,
  no_disponibles: j.noDisponibles,
  total: j.total,
  alguno_incompleto: j.algunoIncompleto,
});

/** CU-22 (v2) · Catálogo y disponibilidad de la ludoteca escolar (Docente y Encargado). */
@Controller('instituciones')
@UseGuards(AuthGuard)
export class LudotecaController {
  constructor(
    private readonly escuelas: VerMisEscuelas,
    private readonly catalogo: VerCatalogoLudoteca,
    private readonly ficha: VerFichaLudoteca,
    private readonly porCodigo: ConsultarEjemplarPorCodigo,
  ) {}

  /** A5: escuelas donde soy miembro activo, con mi rol (selector de establecimiento). */
  @Get('mine/membresias')
  async misEscuelas(@Req() req: RequestAutenticada) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    return { escuelas: await this.escuelas.ejecutar(req.autenticado.id) };
  }

  @Get(':institucion_id/ludoteca/catalogo')
  async verCatalogo(
    @Req() req: RequestAutenticada,
    @Param('institucion_id') institucionId: string,
    @Query(new ZodValidationPipe(filtroSchema)) q: z.infer<typeof filtroSchema>,
  ) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    try {
      const v = await this.catalogo.ejecutar({
        institucionId,
        usuarioId: req.autenticado.id,
        filtro: {
          q: q.q ?? null,
          nivelId: q.nivel_id ?? null,
          materiaId: q.materia_id ?? null,
          habilidadId: q.habilidad_id ?? null,
          duracionMax: q.duracion_max ?? null,
          jugadores: q.jugadores ?? null,
          soloDisponibles: q.solo_disponibles === 'true',
        },
      });
      return {
        rol: v.rol,
        estado_suscripcion: v.estadoSuscripcion,
        prestamos_habilitados: v.prestamosHabilitados,
        en_preparacion: v.enPreparacion,
        juegos: v.juegos.map(aJuegoJson),
        opciones: v.opciones,
      };
    } catch (e) {
      mapearError(e);
    }
  }

  @Get(':institucion_id/ludoteca/catalogo/:producto_id')
  async verFicha(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string, @Param('producto_id') productoId: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId) || !UUID_RE.test(productoId)) mapearError(new PlantelNoVisible());
    try {
      const v = await this.ficha.ejecutar({ institucionId, usuarioId: req.autenticado.id, productoId });
      return {
        rol: v.rol,
        prestamos_habilitados: v.prestamosHabilitados,
        ficha: {
          ...aJuegoJson(v.ficha),
          descripcion: v.ficha.descripcion,
          resumen_pedagogico: v.ficha.resumenPedagogico,
          notas_continuidad: v.ficha.notasContinuidad,
          tutorial_url: v.ficha.tutorialUrl,
        },
        ejemplares:
          v.ejemplares?.map((e) => ({
            id: e.id,
            codigo: e.codigo,
            ubicacion: e.ubicacion,
            condicion: e.condicion,
            prestamo: e.prestamo && { docente: e.prestamo.docente, curso: e.prestamo.curso, desde: e.prestamo.desde.toISOString() },
            tickets_abiertos: e.ticketsAbiertos,
          })) ?? null,
        tiene_prestamo_activo: v.tienePrestamoActivo,
      };
    } catch (e) {
      mapearError(e);
    }
  }

  /**
   * CU-22 A7 (V97) · Escaneo QR / Code 128 en la APK (o ingreso manual del código, RNFM-04).
   * Devuelve el juego para abrir su ficha y las acciones permitidas según rol y estado. RN-22.2: el
   * detalle físico solo para el Encargado. RN-01: sin datos comerciales.
   */
  @Get(':institucion_id/ludoteca/ejemplares/:codigo')
  async porCodigoDeEjemplar(@Req() req: RequestAutenticada, @Param('institucion_id') institucionId: string, @Param('codigo') codigoCrudo: string) {
    if (req.autenticado === undefined) throw new UnauthorizedException();
    if (!UUID_RE.test(institucionId)) mapearError(new PlantelNoVisible());
    const codigo = codigoCrudo.trim();
    if (!CODIGO_RE.test(codigo)) mapearError(new EjemplarNoCorresponde());
    try {
      const v = await this.porCodigo.ejecutar({ institucionId, usuarioId: req.autenticado.id, codigo });
      return {
        rol: v.rol,
        producto: v.producto,
        ejemplar: v.ejemplar && {
          id: v.ejemplar.id,
          codigo: v.ejemplar.codigo,
          ubicacion: v.ejemplar.ubicacion,
          condicion: v.ejemplar.condicion,
          prestamo: v.ejemplar.prestamo && {
            id: v.ejemplar.prestamo.id,
            docente: v.ejemplar.prestamo.docente,
            curso: v.ejemplar.prestamo.curso,
            desde: v.ejemplar.prestamo.desde.toISOString(),
          },
          tickets_abiertos: v.ejemplar.ticketsAbiertos,
        },
        mi_prestamo_id: v.miPrestamoId,
        acciones: v.acciones,
      };
    } catch (e) {
      mapearError(e);
    }
  }
}
