import { Body, Controller, Get, HttpException, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../../platform/auth/admin.guard';
import { AuthGuard } from '../../../../platform/auth/auth.guard';
import type { RequestAutenticada } from '../../../../platform/auth/autenticado';
import { ZodValidationPipe } from '../../../../platform/http/zod-validation.pipe';
import { GuardarPaquete, ListarPaquetesAdmin } from '../../application/paquetes-admin';
import {
  NivelNoB2bParaPaquete,
  NombrePaqueteDuplicado,
  PaqueteNoEncontrado,
  ProductoNoDisponibleEnPaquete,
} from '../../domain/errores';
import type { PaqueteAdmin } from '../../domain/ports/paquetes-admin.repository';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cuerpo de alta/edición (CU-30 A4). */
const paqueteSchema = z.object({
  nombre: z.string().trim().min(1).max(150),
  descripcion: z.string().trim().min(1).max(4000),
  nivel_id: z.string().uuid(),
  precio_mensual: z.number().min(0),
  precio_anual: z.number().min(0),
  jornadas_incluidas: z.number().int().min(0).max(32767),
  activo: z.boolean().default(true),
  items: z
    .array(z.object({ producto_id: z.string().uuid(), cantidad: z.number().int().min(1).max(100000) }))
    .min(1, 'Agregá al menos un juego a la composición del paquete')
    .max(200)
    .refine((l) => new Set(l.map((i) => i.producto_id)).size === l.length, 'Un juego no puede repetirse en el paquete'),
});
type PaqueteBody = z.infer<typeof paqueteSchema>;

function aDto(p: PaqueteAdmin) {
  return {
    id: p.id,
    nombre: p.nombre,
    descripcion: p.descripcion,
    nivel_id: p.nivelId,
    nivel_nombre: p.nivelNombre,
    precio_mensual: p.precioMensual,
    precio_anual: p.precioAnual,
    jornadas_incluidas: p.jornadasIncluidas,
    activo: p.activo,
    items: p.items.map((i) => ({ producto_id: i.productoId, producto_nombre: i.productoNombre, cantidad: i.cantidad })),
  };
}

function datos(b: PaqueteBody) {
  return {
    nombre: b.nombre,
    descripcion: b.descripcion,
    nivelId: b.nivel_id,
    precioMensual: b.precio_mensual,
    precioAnual: b.precio_anual,
    jornadasIncluidas: b.jornadas_incluidas,
    activo: b.activo,
    items: b.items.map((i) => ({ productoId: i.producto_id, cantidad: i.cantidad })),
  };
}

function mapearError(error: unknown): never {
  if (error instanceof PaqueteNoEncontrado) throw new HttpException({ title: 'No encontrado', detail: error.message }, 404);
  if (error instanceof NombrePaqueteDuplicado) throw new HttpException({ title: 'Conflicto', detail: error.message }, 409);
  if (error instanceof NivelNoB2bParaPaquete || error instanceof ProductoNoDisponibleEnPaquete) {
    throw new HttpException({ title: 'Dato inválido', detail: error.message }, 422);
  }
  throw error;
}

/** CU-30 (v2) A4 · Paquetes Base de Ludoteca B2B (solo Administrador). */
@Controller('admin/paquetes')
@UseGuards(AuthGuard, AdminGuard)
export class AdminPaquetesController {
  constructor(
    private readonly listarPaquetes: ListarPaquetesAdmin,
    private readonly guardarPaquete: GuardarPaquete,
  ) {}

  @Get()
  async listar() {
    return { paquetes: (await this.listarPaquetes.ejecutar()).map(aDto) };
  }

  @Post()
  async crear(@Req() req: RequestAutenticada, @Body(new ZodValidationPipe(paqueteSchema)) body: PaqueteBody) {
    try {
      return { paquete: aDto(await this.guardarPaquete.ejecutar({ datos: datos(body), adminId: req.autenticado!.id })) };
    } catch (e) {
      mapearError(e);
    }
  }

  @Put(':paquete_id')
  async actualizar(
    @Req() req: RequestAutenticada,
    @Param('paquete_id') paqueteId: string,
    @Body(new ZodValidationPipe(paqueteSchema)) body: PaqueteBody,
  ) {
    try {
      if (!UUID_RE.test(paqueteId)) throw new PaqueteNoEncontrado();
      return {
        paquete: aDto(await this.guardarPaquete.ejecutar({ id: paqueteId, datos: datos(body), adminId: req.autenticado!.id })),
      };
    } catch (e) {
      mapearError(e);
    }
  }
}
