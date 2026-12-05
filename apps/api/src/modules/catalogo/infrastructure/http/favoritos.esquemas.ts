import { z } from 'zod';

/** Cuerpo de POST /favorites (CU-09 paso 4 / RN-09.2: exactamente un destino, juego o editorial). */
export const guardarFavoritoSchema = z
  .object({
    producto_id: z.string().uuid().nullish(),
    editorial_id: z.string().uuid().nullish(),
  })
  .refine((v) => [v.producto_id, v.editorial_id].filter((x) => x != null).length === 1, {
    message: 'Debés indicar un juego o una editorial para guardar como favorito.',
  });
export type GuardarFavoritoBody = z.infer<typeof guardarFavoritoSchema>;
