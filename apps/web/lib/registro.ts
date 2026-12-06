// CU-01 v2 · Reglas del formulario de alta. Espejo de las que revalida el servidor
// (apps/api/src/modules/identidad/domain/registro.ts): acá solo adelantan el aviso al usuario.

export const NOMBRE_MIN = 3;
export const NOMBRE_MAX = 150;
export const CONTRASENA_MIN = 8;
export const CONTRASENA_MAX = 128;

export type CampoRegistro = 'nombre_completo' | 'email' | 'contrasena' | 'confirmar_contrasena' | 'acepta_terminos';
export type ErroresRegistro = Partial<Record<CampoRegistro, string>>;

export interface DatosRegistro {
  nombre_completo: string;
  email: string;
  contrasena: string;
  confirmar_contrasena: string;
  acepta_terminos: boolean;
}

/** Requisitos de la contraseña, en el orden en que se muestran. */
export function requisitosContrasena(c: string): { id: string; texto: string; cumplido: boolean }[] {
  return [
    { id: 'largo', texto: `Entre ${CONTRASENA_MIN} y ${CONTRASENA_MAX} caracteres`, cumplido: c.length >= CONTRASENA_MIN && c.length <= CONTRASENA_MAX },
    { id: 'mayuscula', texto: 'Una letra mayúscula', cumplido: /\p{Lu}/u.test(c) },
    { id: 'minuscula', texto: 'Una letra minúscula', cumplido: /\p{Ll}/u.test(c) },
    { id: 'numero', texto: 'Un número', cumplido: /\d/.test(c) },
  ];
}

export function validarCampo(campo: CampoRegistro, d: DatosRegistro): string | undefined {
  switch (campo) {
    case 'nombre_completo': {
      const n = [...d.nombre_completo.trim().replace(/\s+/g, ' ')].length;
      return n < NOMBRE_MIN || n > NOMBRE_MAX ? `Ingresá tu nombre y apellido (entre ${NOMBRE_MIN} y ${NOMBRE_MAX} caracteres).` : undefined;
    }
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim()) && d.email.trim().length <= 254
        ? undefined
        : 'Ingresá un correo electrónico válido, con el formato vos@escuela.edu.ar.';
    case 'contrasena':
      return requisitosContrasena(d.contrasena).every((r) => r.cumplido)
        ? undefined
        : 'La contraseña no cumple todos los requisitos de la lista.';
    case 'confirmar_contrasena':
      return d.confirmar_contrasena === d.contrasena ? undefined : 'Las contraseñas no coinciden.';
    case 'acepta_terminos':
      return d.acepta_terminos ? undefined : 'Para crear tu cuenta tenés que aceptar los Términos y la Política de Privacidad.';
  }
}

export const CAMPOS_REGISTRO: CampoRegistro[] = ['nombre_completo', 'email', 'contrasena', 'confirmar_contrasena', 'acepta_terminos'];

export function validarRegistro(d: DatosRegistro): ErroresRegistro {
  const errores: ErroresRegistro = {};
  for (const c of CAMPOS_REGISTRO) {
    const e = validarCampo(c, d);
    if (e !== undefined) errores[c] = e;
  }
  return errores;
}
