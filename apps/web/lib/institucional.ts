/**
 * V134: datos de contacto y redes de Acalud, en un solo lugar (pie, portada y formulario de contacto).
 * Son DATOS DE EJEMPLO del proyecto académico: la casilla, el teléfono y las cuentas todavía no
 * existen (reunión del 14/12/2026). Cuando haya cuentas reales se cambian acá y en ningún otro lado.
 */
export const CORREO_CONTACTO = 'contacto@acalud.com.ar';

/** Teléfono de muestra: el formato es deliberadamente de relleno para que no se confunda con uno real. */
export const TELEFONO_CONTACTO = { visible: '+54 11 0000-0000', enlace: 'tel:+541100000000' };

export const HORARIO_ATENCION = 'Lunes a viernes, de 9 a 18 h';

export type RedSocial = 'instagram' | 'linkedin' | 'youtube';

/** Por ahora apuntan a la portada de cada red; se reemplazan por los perfiles cuando se creen. */
export const REDES: ReadonlyArray<{ red: RedSocial; nombre: string; url: string }> = [
  { red: 'instagram', nombre: 'Instagram', url: 'https://www.instagram.com/' },
  { red: 'linkedin', nombre: 'LinkedIn', url: 'https://www.linkedin.com/' },
  { red: 'youtube', nombre: 'YouTube', url: 'https://www.youtube.com/' },
];
