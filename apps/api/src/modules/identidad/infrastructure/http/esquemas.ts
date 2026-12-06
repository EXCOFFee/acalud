import { z } from 'zod';
import { LONGITUD_MAX_CONTRASENA, LONGITUD_MIN_CONTRASENA } from '../../domain/contrasena';

// Los campos se validan en el dominio (CU-01 A3) para devolver un mensaje por campo con el texto
// del CU; acá solo se exige que el cuerpo sea un objeto.
export const registroSchema = z.object({
  nombre_completo: z.unknown(),
  email: z.unknown(),
  contrasena: z.unknown(),
  confirmar_contrasena: z.unknown(),
  acepta_terminos: z.unknown(),
});
export type RegistroInput = z.infer<typeof registroSchema>;

// El login valida presencia (la fortaleza se exige al registrar). Coherente con H-12/2.4.
export const loginSchema = z.object({
  // CU-02 paso 5: el servidor quita los espacios antes de validar y normalizar el correo.
  email: z.string().trim().email(),
  contrasena: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const verificacionSchema = z.object({
  token: z.string().min(1),
});
export type VerificacionInput = z.infer<typeof verificacionSchema>;

export const recuperacionSchema = z.object({
  email: z.string().email(),
});
export type RecuperacionInput = z.infer<typeof recuperacionSchema>;

// El campo se llama `contrasena_nueva` por contrato (2.4 openapi). La fortaleza real (filtrada)
// se valida en el caso de uso; acá solo la longitud PA-01.
export const restablecerSchema = z.object({
  token: z.string().min(1),
  contrasena_nueva: z.string().min(LONGITUD_MIN_CONTRASENA).max(LONGITUD_MAX_CONTRASENA),
});
export type RestablecerInput = z.infer<typeof restablecerSchema>;

export const cambioEmailSchema = z.object({
  nuevo_email: z.string().email(),
  contrasena: z.string().min(1),
});
export type CambioEmailInput = z.infer<typeof cambioEmailSchema>;

export const confirmarCambioEmailSchema = z.object({
  token: z.string().min(1),
});
export type ConfirmarCambioEmailInput = z.infer<typeof confirmarCambioEmailSchema>;

export const perfilSchema = z.object({
  // trim antes de medir: "   " no es un nombre (antes pasaba Zod y explotaba en 500 más adentro).
  nombre: z.string().trim().min(1),
  apellido: z.string().trim().min(1),
  nivel_educativo: z.string().nullable().optional(),
  materia: z.string().nullable().optional(),
  institucion: z.string().nullable().optional(),
});
export type PerfilInput = z.infer<typeof perfilSchema>;
