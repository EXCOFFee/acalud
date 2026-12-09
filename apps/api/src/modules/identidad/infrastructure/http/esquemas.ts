import { z } from 'zod';

// Los campos se validan en el dominio (CU-01 A3) para devolver un mensaje por campo con el texto
// del CU; acá solo se exige que el cuerpo sea un objeto. zod 4: `z.unknown()` exige la clave; `.optional()` la deja faltar.
export const registroSchema = z.object({
  nombre_completo: z.unknown().optional(),
  email: z.unknown().optional(),
  contrasena: z.unknown().optional(),
  confirmar_contrasena: z.unknown().optional(),
  acepta_terminos: z.unknown().optional(),
  // V90 · trampa anti-bot (debe llegar vacía) y milisegundos que el formulario estuvo en pantalla.
  sitio_web: z.unknown().optional(),
  ms_formulario: z.unknown().optional(),
});
export type RegistroInput = z.infer<typeof registroSchema>;

// El login valida presencia (la fortaleza se exige al registrar). Coherente con H-12/2.4.
export const loginSchema = z.object({
  // CU-02 paso 5: el servidor quita los espacios antes de validar y normalizar el correo.
  email: z.string().trim().email(),
  contrasena: z.string().min(1),
  // CU-02 A8 (V96): la APK se identifica para que el servidor exija membresía escolar.
  cliente: z.enum(['web', 'apk']).optional(),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const verificacionSchema = z.object({
  token: z.string().min(1),
});
export type VerificacionInput = z.infer<typeof verificacionSchema>;

// CU-04 A6: el formato del correo se valida en el controlador para devolver el mensaje por campo del CU.
export const recuperacionSchema = z.object({
  email: z.string().max(320),
});
export type RecuperacionInput = z.infer<typeof recuperacionSchema>;

// CU-04 A4: fortaleza, coincidencia y contraseña filtrada se validan en el caso de uso, un mensaje por
// campo; acá solo se acota el tamaño para no hashear cadenas enormes.
export const restablecerSchema = z.object({
  token: z.string().min(1).max(512),
  contrasena_nueva: z.string().max(1024),
  confirmar_contrasena: z.string().max(1024),
});
export type RestablecerInput = z.infer<typeof restablecerSchema>;

export const validarEnlaceSchema = z.object({ token: z.string().min(1).max(512) });
export type ValidarEnlaceInput = z.infer<typeof validarEnlaceSchema>;

// CU-06 (v2): formato, coincidencia y diferencia con el actual se validan en el dominio, un mensaje por campo.
export const cambioEmailSchema = z.object({
  nuevo_email: z.string().max(320),
  confirmar_email: z.string().max(320),
  contrasena: z.string().max(1000),
});
export type CambioEmailInput = z.infer<typeof cambioEmailSchema>;

export const confirmarCambioEmailSchema = z.object({
  token: z.string().min(1),
});
export type ConfirmarCambioEmailInput = z.infer<typeof confirmarCambioEmailSchema>;

// CU-05 (v2): el nombre y los ids se validan en el dominio, un mensaje por campo; acá solo se acota el tamaño.
export const perfilSchema = z.object({
  nombre_completo: z.string().max(1000),
  niveles: z.array(z.unknown()).max(200).optional(),
  materias: z.array(z.unknown()).max(200).optional(),
  notify_offers: z.boolean().optional(),
});
export type PerfilInput = z.infer<typeof perfilSchema>;
