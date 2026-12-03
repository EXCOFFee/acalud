import { z } from 'zod';

const urlHttp = z
  .string()
  .trim()
  .max(500)
  .url('Ingresá una URL válida.')
  .refine((u) => /^https?:\/\//i.test(u), 'La URL debe empezar con http:// o https://');

const ids = z.array(z.string().uuid()).max(50);
const unicos = (lista: string[]) => new Set(lista).size === lista.length;
const entero = (min: number) => z.number().int().min(min);

/**
 * Cuerpo de POST /admin/products y PUT /admin/products/:id (CU-30 v2, paso 5). La edición reenvía
 * el formulario completo. Sin stock (RN-30.2: CU-31), sin URL de compra externa (RN-07), sin
 * categoría ni demo (Fase 2).
 */
export const productoAdminSchema = z
  .object({
    // Identificación y editorial
    editorial_id: z.string().uuid(),
    sku: z.string().trim().min(1).max(60),
    titulo: z.string().trim().min(1, 'El título es obligatorio').max(180),
    descripcion: z.string().trim().min(1, 'La descripción es obligatoria').max(10000),
    imagen_url: urlHttp.nullish(),
    // Curaduría pedagógica
    resumen_pedagogico: z.string().trim().min(1, 'El resumen pedagógico es obligatorio').max(10000),
    notas_continuidad: z.string().trim().max(10000).nullish(),
    tutorial_url: urlHttp.nullish(),
    niveles: ids.min(1, 'Elegí al menos un nivel educativo').refine(unicos, 'Hay niveles repetidos'),
    materias: ids.default([]).refine(unicos, 'Hay materias repetidas'),
    habilidades: ids.min(1, 'Elegí al menos una habilidad blanda').refine(unicos, 'Hay habilidades repetidas'),
    // Ficha técnica y logística
    edad_minima: entero(3),
    edad_maxima: entero(3).nullish(),
    jugadores_min: entero(1),
    jugadores_max: entero(1),
    duracion_minutos: entero(1),
    peso_gramos: entero(1),
    largo_cm: entero(1).nullish(),
    ancho_cm: entero(1).nullish(),
    alto_cm: entero(1).nullish(),
    // Precio y descuento por volumen B2C (RN-30.1)
    precio: z.number().min(0, 'El precio debe ser mayor o igual a 0'),
    umbral_mayorista: entero(2).nullish(),
    descuento_mayorista_porcentaje: z.number().gt(0).max(100).nullish(),
    activo: z.boolean().default(true),
  })
  .refine((v) => v.edad_maxima == null || v.edad_maxima >= v.edad_minima, {
    message: 'La edad máxima debe ser mayor o igual a la mínima',
    path: ['edad_maxima'],
  })
  .refine((v) => v.jugadores_max >= v.jugadores_min, {
    message: 'Los jugadores máximos deben ser mayores o iguales a los mínimos',
    path: ['jugadores_max'],
  })
  .refine((v) => (v.umbral_mayorista == null) === (v.descuento_mayorista_porcentaje == null), {
    // A6 / RN-30.1
    message: 'Para el descuento por volumen completá la cantidad mínima y el porcentaje, o dejá ambos vacíos',
    path: ['umbral_mayorista'],
  });

export type ProductoAdminBody = z.infer<typeof productoAdminSchema>;

/** Query de GET /admin/products (CU-30 paso 3). */
export const listadoProductosAdminSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  editorial_id: z.string().uuid().optional(),
  nivel_id: z.string().uuid().optional(),
  estado: z.enum(['activo', 'inactivo']).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanio: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListadoProductosAdminQuery = z.infer<typeof listadoProductosAdminSchema>;
