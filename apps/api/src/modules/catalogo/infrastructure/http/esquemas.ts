import { z } from 'zod';
import { ORDENES_CATALOGO, type OrdenCatalogo } from '../../domain/juego';

/** `?nivel=a&nivel=b` llega como arreglo; uno solo, como texto. Se normaliza a arreglo de uuid. */
const listaUuid = z.preprocess(
  (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]),
  z.array(z.string().uuid('Identificador inválido.')).max(30),
);
const entero = (min: number, max: number, campo: string) =>
  z.coerce.number({ invalid_type_error: `${campo} debe ser un número.` }).int(`${campo} debe ser un número entero.`).min(min, `${campo} no puede ser negativo.`).max(max).optional();

/** CU-07 · query del listado. A6: negativos y no numéricos se rechazan acá (422). */
export const listadoQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  nivel: listaUuid,
  materia: listaUuid,
  habilidad: listaUuid,
  editorial: listaUuid,
  edad: entero(0, 120, 'La edad'),
  jugadores: entero(1, 100, 'La cantidad de jugadores'),
  duracion_max: entero(1, 1440, 'La duración'),
  precio_min: z.coerce.number().min(0, 'El precio no puede ser negativo.').optional(),
  precio_max: z.coerce.number().min(0, 'El precio no puede ser negativo.').optional(),
  con_stock: z.enum(['true', 'false']).optional(),
  orden: z.enum(ORDENES_CATALOGO as [OrdenCatalogo, ...OrdenCatalogo[]]).default('relevancia'),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(60).default(24),
});
export type ListadoQuery = z.infer<typeof listadoQuerySchema>;
