import { Controller, Get, HttpException, Param, Query, Req, UseGuards } from '@nestjs/common';
import { OpcionalAuthGuard } from '../../../../platform/auth/opcional-auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { ListarJuegos, type ListadoJuegos } from '../../application/listar-juegos';
import { VerFiltrosCatalogo, VerJuegosSimilares } from '../../application/ver-juego';
import { VerJuego } from '../../application/ver-juego';
import { FiltroCatalogoInvalido, JuegoNoEncontrado } from '../../domain/errores';
import type { FiltrosDisponibles, JuegoDetalle, JuegoResumen } from '../../domain/juego';
import { type ListadoQuery, listadoQuerySchema } from './esquemas';

export const PROBLEMA_FILTRO_CATALOGO = 'urn:acalud:problema:filtro-catalogo-invalido';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * CU-07 (v2) · Catálogo público (read-only). Listado, ficha, similares y filtros sin sesión; con
 * sesión, los filtros traen el perfil docente (A2). Las demos y descargas siguen expuestas hasta el
 * retiro de Fase 2, pero la ficha ya no las ofrece (RN-07.3).
 */
@Controller('catalogo')
export class CatalogoController {
  constructor(
    private readonly listar: ListarJuegos,
    private readonly ver: VerJuego,
    private readonly verSimilares: VerJuegosSimilares,
    private readonly verFiltros: VerFiltrosCatalogo,
  ) {}

  /** Paso 2 / A2. */
  @Get('filtros')
  @UseGuards(OpcionalAuthGuard)
  async filtros(@Req() req: RequestAutenticada): Promise<FiltrosDisponibles> {
    return this.verFiltros.ejecutar(req.autenticado?.id ?? null);
  }

  @Get('juegos')
  async listarJuegos(
    @Query(new ZodValidationPipe(listadoQuerySchema)) query: ListadoQuery,
  ): Promise<ListadoJuegos> {
    try {
      return await this.listar.ejecutar({
        q: query.q,
        niveles: query.nivel,
        materias: query.materia,
        habilidades: query.habilidad,
        editoriales: query.editorial,
        edad: query.edad,
        jugadores: query.jugadores,
        duracionMax: query.duracion_max,
        precioMin: query.precio_min,
        precioMax: query.precio_max,
        soloConStock: query.con_stock === 'true',
        orden: query.orden,
        pagina: query.pagina,
        tamanio: query.tamanio,
      });
    } catch (error) {
      if (error instanceof FiltroCatalogoInvalido) {
        throw new HttpException(
          { type: PROBLEMA_FILTRO_CATALOGO, title: 'Filtros inválidos', detail: error.message, errores: error.errores },
          422,
        ); // A6
      }
      throw error;
    }
  }

  /** A4 / V39: sugerencias para un juego inexistente o dado de baja (también responde si existe). */
  @Get('juegos/:juego_id/similares')
  async similares(@Param('juego_id') juegoId: string): Promise<{ datos: JuegoResumen[] }> {
    // Un id mal formado no corresponde a ningún juego: se sugieren los recomendados.
    const id = UUID_RE.test(juegoId) ? juegoId : '00000000-0000-0000-0000-000000000000';
    return { datos: await this.verSimilares.ejecutar(id) };
  }

  /** Paso 7. A4: inexistente, dado de baja o id mal formado → 404. */
  @Get('juegos/:juego_id')
  async verJuego(@Param('juego_id') juegoId: string): Promise<JuegoDetalle> {
    try {
      if (!UUID_RE.test(juegoId)) throw new JuegoNoEncontrado();
      return await this.ver.ejecutar(juegoId);
    } catch (error) {
      if (error instanceof JuegoNoEncontrado) {
        throw new HttpException({ title: 'No encontrado', detail: 'Este juego ya no se encuentra disponible en el catálogo' }, 404);
      }
      throw error;
    }
  }
}
