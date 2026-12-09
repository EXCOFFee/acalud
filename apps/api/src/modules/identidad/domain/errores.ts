import { ErrorDeDominio } from '../../../shared/errors/problem-details';
import type { ErrorCampoPerfil } from './perfil-pedagogico';
import {
  type ErrorCampoCambioCorreo,
  MENSAJE_CONTRASENA_ACTUAL_INCORRECTA,
  MENSAJE_CORREO_OCUPADO,
  MENSAJE_CORREO_YA_NO_DISPONIBLE,
  MENSAJE_DEMASIADOS_INTENTOS_CAMBIO,
  MENSAJE_ENLACE_CAMBIO_VENCIDO,
} from './cambio-correo';
import { MENSAJE_ENLACE_VENCIDO, type ErrorCampoRestablecimiento } from './recuperacion';
import { MENSAJE_CORREO_REGISTRADO, MENSAJE_REGISTRO_BLOQUEADO, type ErrorCampoRegistro } from './registro';

/** La contraseña figura en listas de contraseñas comprometidas (PA-01 / ASVS 2.1.7). → 422 */
export class ContrasenaFiltrada extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('La contraseña figura en listas de contraseñas comprometidas');
  }
}

/** Email o contraseña incorrectos (mensaje único anti-enumeración, CU-002 E1). → 401 */
export class CredencialesInvalidas extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El correo electrónico o la contraseña son incorrectos.');
  }
}

/** Cuenta bloqueada temporalmente por fuerza bruta (PA-02 E2). → 423 */
export class CuentaBloqueada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Superaste el máximo de intentos fallidos. Esperá unos minutos o restablecé tu contraseña.');
  }
}

/** Token de verificación/recuperación inexistente, vencido o ya usado (CU-E02 E1; CU-04 A3). → 410 */
export class TokenInvalido extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super(MENSAJE_ENLACE_VENCIDO);
  }
}

/** CU-04 A4: la contraseña nueva es débil, no coincide con su confirmación o es igual a la actual. → 422 */
export class DatosRestablecimientoInvalidos extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly errores: ErrorCampoRestablecimiento[]) {
    super('Revisá la contraseña nueva');
  }
}

/** La contraseña vigente ingresada no coincide (CU-34 A1, RN-006). → 401 */
export class ContrasenaIncorrecta extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super(MENSAJE_CONTRASENA_ACTUAL_INCORRECTA);
  }
}

/** El nuevo correo ya está registrado en otra cuenta (CU-06 A4, texto del CU: V84). → 422 */
export class EmailYaRegistrado extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super(MENSAJE_CORREO_OCUPADO);
  }
}

/** CU-05 A4: nombre fuera de rango o nivel/materia inexistente (un mensaje por campo). → 422 */
export class DatosPerfilInvalidos extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly errores: ErrorCampoPerfil[]) {
    super('Revisá los datos del perfil');
  }
}

/** El nuevo correo es idéntico al actual (CU-34 A3). → 422 */
export class EmailIgualAlActual extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('El nuevo correo debe ser diferente al correo actual');
  }
}

/** CU-01 A3: campos del alta inválidos (un mensaje por campo). → 422 */
export class DatosRegistroInvalidos extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly errores: ErrorCampoRegistro[]) {
    super('Revisá los datos del formulario');
  }
}

/** V90: el alta tiene señales de automatización (campo trampa o envío instantáneo). → 422 genérico, sin cuenta. */
export class RegistroBloqueado extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super(MENSAJE_REGISTRO_BLOQUEADO);
  }
}

/** CU-01 A2: el correo ya tiene cuenta (V65: se informa de forma explícita, como pide el CU). → 409 */
export class CorreoYaRegistrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super(MENSAJE_CORREO_REGISTRADO);
  }
}

/** CU-02 A4: la cuenta existe y la contraseña es correcta, pero está desactivada. → 403 */
export class CuentaDesactivada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Tu cuenta se encuentra desactivada. Contactá al soporte de Acalud para más información.');
  }
}

/**
 * CU-02 A8 (v2.5, V96): la APK es exclusiva del Módulo B. Una cuenta sin membresía escolar
 * (`active` o `invited`) o un admin global no puede ingresar desde el móvil. → 403
 */
export class AccesoMovilSoloLudotecas extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super(
      'La aplicación móvil es exclusiva para Ludotecas Escolares. Ingresá desde el navegador web para acceder a la tienda o al Backoffice',
    );
  }
}

/** CU-06 A3: correo inválido, igual al actual o con confirmación distinta (un mensaje por campo). → 422 */
export class DatosCambioCorreoInvalidos extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly errores: ErrorCampoCambioCorreo[]) {
    super('Revisá los datos del cambio de correo');
  }
}

/** CU-06 A2/A7: demasiadas contraseñas erróneas seguidas al pedir el cambio. → 429 */
export class DemasiadosIntentosCambioCorreo extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super(MENSAJE_DEMASIADOS_INTENTOS_CAMBIO);
  }
}

/** CU-06 A5: enlace de confirmación vencido, inexistente o ya usado. → 410 */
export class EnlaceCambioCorreoInvalido extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super(MENSAJE_ENLACE_CAMBIO_VENCIDO);
  }
}

/** CU-06 A4 (paso 10): otra cuenta tomó el correo entre el pedido y la confirmación. → 409 */
export class CorreoYaNoDisponible extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super(MENSAJE_CORREO_YA_NO_DISPONIBLE);
  }
}
