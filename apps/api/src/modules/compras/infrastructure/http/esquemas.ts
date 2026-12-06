import { z } from 'zod';
import { MENSAJE_CODIGO_POSTAL_INVALIDO, normalizarCodigoPostal } from '../../domain/codigo-postal';

/** CU-10 A6: texto literal para una cantidad cero, negativa o no numérica. */
export const MENSAJE_CANTIDAD_INVALIDA = 'Ingresá una cantidad válida mayor o igual a 1.';
/** Tope técnico de unidades por línea (el límite real es el stock, A2). */
const MAX_UNIDADES = 9999;

const cantidad = (minimo: 0 | 1) =>
  z
    .number({ invalid_type_error: MENSAJE_CANTIDAD_INVALIDA, required_error: MENSAJE_CANTIDAD_INVALIDA })
    .int(MENSAJE_CANTIDAD_INVALIDA)
    .min(minimo, MENSAJE_CANTIDAD_INVALIDA)
    .max(MAX_UNIDADES);

const lineaSchema = z.object({ producto_id: z.string().uuid(), cantidad: cantidad(1) });

/** POST /carrito/lineas (paso 1): el cliente manda solo juego y cantidad, jamás precios (RN-10.5). */
export const agregarSchema = lineaSchema;
export type AgregarInput = z.infer<typeof agregarSchema>;

/** PUT /carrito/lineas/{id} (A4): fija la cantidad; 0 quita la línea. */
export const cantidadSchema = z.object({ cantidad: cantidad(0) });
export type CantidadInput = z.infer<typeof cantidadSchema>;

/** Carrito del navegador (A1): hasta 100 juegos distintos. */
const lineasSchema = z.array(lineaSchema).max(100);

/** POST /carrito/cotizar (A1): cotiza el carrito del navegador y, si viene, valida la operación. */
export const cotizarSchema = z.object({
  lineas: lineasSchema,
  operacion: z
    .object({
      tipo: z.enum(['agregar', 'fijar']),
      producto_id: z.string().uuid(),
      cantidad: cantidad(0),
    })
    .refine((o) => o.tipo === 'fijar' || o.cantidad >= 1, {
      message: MENSAJE_CANTIDAD_INVALIDA,
      path: ['cantidad'],
    })
    .optional(),
});
export type CotizarInput = z.infer<typeof cotizarSchema>;

/** POST /carrito/fusionar (A1): el carrito del navegador que se suma al de la cuenta. */
export const fusionarSchema = z.object({ lineas: lineasSchema });
export type FusionarInput = z.infer<typeof fusionarSchema>;

const domicilioSchema = z.object({
  calle: z.string().min(1),
  numero: z.string().min(1),
  codigo_postal: z.string().min(1),
  provincia: z.string().min(1),
  localidad: z.string().min(1),
});

/** Cuerpo de POST /checkout (CU-012): domicilio + envío; el cliente NO manda precios. */
export const checkoutSchema = z.object({
  contexto: z.string().uuid().optional(),
  modalidad_envio: z.enum(['home_delivery', 'branch_pickup']),
  codigo_postal: z.string().min(1),
  domicilio: domicilioSchema,
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;

/**
 * Query string real del webhook de Mercado Pago (CU-12): `data.id` es el payment_id, y es lo
 * que entra en el manifest de la firma (RN-004) — el body no participa de la verificación.
 */
export const webhookQuerySchema = z.object({
  'data.id': z.string().min(1),
});
export type WebhookQuery = z.infer<typeof webhookQuerySchema>;

/** CU-11 A1: código postal argentino (1856, C1425 o B1856ABC, V47). Al menos un ítem. */
export const calcularEnvioSchema = z.object({
  codigo_postal: z
    .string()
    .refine((cp) => normalizarCodigoPostal(cp) !== null, { message: MENSAJE_CODIGO_POSTAL_INVALIDO }),
  items: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        quantity: z.number().int().min(1),
      }),
    )
    .min(1),
});
export type CalcularEnvioInput = z.infer<typeof calcularEnvioSchema>;

export const FiltroHistorialSchema = z.object({
  estado: z.enum(['pending', 'paid', 'shipped', 'delivered', 'cancelled', 'under_review']).optional(),
  // CU-24 RN-009: filtrar el historial institucional del personal.
  order_type: z.enum(['b2c', 'b2b']).optional(),
  orden_por: z.enum(['created_at', 'total_amount']).optional(),
  orden_dir: z.enum(['asc', 'desc']).optional(),
  pagina: z.coerce.number().int().min(1).optional(),
  limite: z.coerce.number().int().min(1).max(100).optional(),
});
export type FiltroHistorialDto = z.infer<typeof FiltroHistorialSchema>;
