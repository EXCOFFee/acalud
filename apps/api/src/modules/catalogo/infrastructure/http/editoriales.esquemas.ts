import { z } from 'zod';

/** `?nivel=a&nivel=b` llega como arreglo; uno solo, como texto. Se normaliza a arreglo de uuid. */
const listaUuid = z.preprocess(
  (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]),
  z.array(z.string().uuid('Identificador inválido.')).max(30),
);

/** CU-08 · query de GET /editoriales (buscador y filtro por nivel, paso 3). */
export const listadoEditorialesQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  nivel: listaUuid,
});
export type ListadoEditorialesQuery = z.infer<typeof listadoEditorialesQuerySchema>;

/** RNF-02: el slug es alfanumérico seguro (minúsculas, números y guiones) antes de tocar la base. */
export const SLUG_SEGURO = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
