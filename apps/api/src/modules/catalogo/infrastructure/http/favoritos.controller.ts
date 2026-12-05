import { Body, Controller, Delete, Get, HttpCode, HttpException, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { EliminarFavorito } from '../../application/eliminar-favorito';
import { GuardarFavorito } from '../../application/guardar-favorito';
import { VerMisFavoritos } from '../../application/ver-mis-favoritos';
import { ElementoFavoritoNoEncontrado, FavoritoNoEncontrado } from '../../domain/errores';
import { type GuardarFavoritoBody, guardarFavoritoSchema } from './favoritos.esquemas';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** CU-09 (v2) · Gestionar Favoritos: juegos y editoriales. Requiere sesión (A1: el anónimo recibe 401). */
@Controller('favorites')
@UseGuards(AuthGuard)
export class FavoritosController {
  constructor(
    private readonly guardarFavorito: GuardarFavorito,
    private readonly verMisFavoritos: VerMisFavoritos,
    private readonly eliminarFavorito: EliminarFavorito,
  ) {}

  /** Paso 8: más recientes primero, con precio, stock y disponibilidad en vivo (RN-09.5). */
  @Get()
  async mios(@Req() req: RequestAutenticada) {
    const favoritos = await this.verMisFavoritos.ejecutar(req.autenticado!.id);
    return favoritos.map((f) => ({
      id: f.id,
      tipo: f.tipo,
      item_id: f.itemId,
      titulo: f.titulo,
      slug: f.slug,
      creado_en: f.createdAt,
      disponible: f.disponible,
      imagen_url: f.imagenUrl,
      editorial: f.editorial,
      precio: f.precio,
      stock: f.stock,
      propia: f.propia,
      juegos_activos: f.juegosActivos,
    }));
  }

  /** 201 si lo guarda; 200 si ya estaba (A3, idempotente). */
  @Post()
  async crear(
    @Req() req: RequestAutenticada,
    @Body(new ZodValidationPipe(guardarFavoritoSchema)) body: GuardarFavoritoBody,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      const { favorito, creado } = await this.guardarFavorito.ejecutar({
        userId: req.autenticado!.id,
        productId: body.producto_id ?? null,
        editorialPartnerId: body.editorial_id ?? null,
      });
      res.status(creado ? 201 : 200);
      return {
        id: favorito.id,
        producto_id: favorito.productId,
        editorial_id: favorito.editorialPartnerId,
        creado_en: favorito.createdAt,
      };
    } catch (error) {
      if (error instanceof ElementoFavoritoNoEncontrado) {
        throw new HttpException({ title: 'No encontrado', detail: error.message }, 404); // A4
      }
      throw error;
    }
  }

  @Delete(':favorito_id')
  @HttpCode(204)
  async eliminar(@Param('favorito_id') favoritoId: string, @Req() req: RequestAutenticada) {
    try {
      if (!UUID_RE.test(favoritoId)) throw new FavoritoNoEncontrado();
      await this.eliminarFavorito.ejecutar(req.autenticado!.id, favoritoId);
    } catch (error) {
      if (error instanceof FavoritoNoEncontrado) {
        throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
      }
      throw error;
    }
  }
}
