/** Política de contraseña (PA-01): 12–128 caracteres, sin reglas de composición. Rige en la recuperación. */
export const LONGITUD_MIN_CONTRASENA = 12;
export const LONGITUD_MAX_CONTRASENA = 128;

export function longitudContrasenaValida(contrasena: string): boolean {
  return (
    contrasena.length >= LONGITUD_MIN_CONTRASENA && contrasena.length <= LONGITUD_MAX_CONTRASENA
  );
}

/** CU-01 v2 paso 2: política del alta (V65). La contraseña filtrada se chequea aparte. */
export const LONGITUD_MIN_CONTRASENA_ALTA = 8;
export const MENSAJE_CONTRASENA_ALTA =
  'La contraseña debe tener entre 8 y 128 caracteres, con al menos una mayúscula, una minúscula y un número.';

export function contrasenaDeAltaValida(contrasena: string): boolean {
  return (
    contrasena.length >= LONGITUD_MIN_CONTRASENA_ALTA &&
    contrasena.length <= LONGITUD_MAX_CONTRASENA &&
    /\p{Lu}/u.test(contrasena) &&
    /\p{Ll}/u.test(contrasena) &&
    /\d/.test(contrasena)
  );
}
