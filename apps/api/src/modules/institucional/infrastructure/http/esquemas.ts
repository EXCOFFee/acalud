import { z } from 'zod';
import { MENSAJES_CUIT, motivoCuitInvalido } from '../../domain/cuit';

/**
 * CU-16 A3: formato XX-XXXXXXXX-X (con o sin guiones) + dígito verificador módulo 11. V148: el
 * mensaje dice cuál de las dos cosas falló.
 */
const cuitSchema = z.string().superRefine((valor, ctx) => {
  const motivo = motivoCuitInvalido(valor);
  if (motivo) ctx.addIssue({ code: 'custom', message: MENSAJES_CUIT[motivo] });
});

const domicilioSchema = z.object({
  calle: z.string().min(1),
  numero: z.string().min(1),
  localidad: z.string().min(1),
  provincia: z.string().min(1),
  codigo_postal: z.string().min(1),
});

const OBLIGATORIOS_A2 = 'Completá todos los campos obligatorios y seleccioná al menos un nivel educativo.';

/** Cuerpo de POST /instituciones (CU-16 paso 3, v2). */
export const registrarInstitucionSchema = z.object({
  nombre_legal: z.string().trim().min(1, OBLIGATORIOS_A2).max(200),
  identificador_tributario: cuitSchema,
  tipo_gestion: z.enum(['estatal', 'privada'], { message: OBLIGATORIOS_A2 }),
  niveles: z.array(z.string().trim().min(1).max(100), { message: OBLIGATORIOS_A2 }).min(1, OBLIGATORIOS_A2).max(10),
  domicilio: domicilioSchema,
  email_institucional: z
    .string()
    .trim()
    .email('Ingresá un correo electrónico institucional válido.') // CU-16 A4
    .max(255),
  telefono: z.string().max(30).nullish(),
  entidad_facturacion: z.string().max(200).nullish(), // RN-16.3
});

export type RegistrarInstitucionInput = z.infer<typeof registrarInstitucionSchema>;
