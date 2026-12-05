import { ErrorDeDominio } from '../../../shared/errors/problem-details';

/**
 * CU-16 (v2) precondición + CU-01 RN-01.4: registrar una institución exige la cuenta verificada.
 * → 403: no es un recurso ajeno (eso sería 404), es un permiso que a la propia cuenta le falta.
 */
export class CuentaSinVerificar extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Verificá tu correo electrónico para registrar una institución educativa.');
  }
}

/** CU-16 A5 / RN-16.1: el CUIT ya está registrado. → 409. */
export class CuitDuplicado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super(
      'Ya existe una institución registrada con ese CUIT. Si necesitás solicitar acceso como encargado, contactá al soporte de Acalud.',
    );
  }
}

/** CU-16 A6 / RN-16.1: el correo institucional ya está asociado a otra institución. → 409. */
export class EmailInstitucionalDuplicado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El correo institucional ingresado ya está asociado a otra institución.');
  }
}

/**
 * CU-21 A1: el caller es miembro de la institución pero no encargado activo. → 403 (el CU pide
 * informarlo; precedente CU-29 A7.3: el CU le gana a la convención "ajeno = 404"). Si ni siquiera
 * es miembro, se responde 404 con `PlantelNoVisible`.
 */
export class SoloEncargadoGestionaPlantel extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo el Encargado Institucional está habilitado para gestionar el plantel docente.');
  }
}

/** CU-21: institución inexistente, inactiva o ajena al caller. → 404. */
export class PlantelNoVisible extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No encontramos esa institución.');
  }
}

/** CU-21: el miembro no existe en esa institución. → 404. */
export class MiembroNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No encontramos ese miembro en el plantel.');
  }
}

/** CU-21 A2: el correo no tiene cuenta y el Encargado todavía no confirmó invitarlo igual. → 409. */
export class CorreoSinCuenta extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super(
      'No encontramos una cuenta registrada con ese correo. ¿Deseás enviarle una invitación para que cree su cuenta en Acalud?',
    );
  }
}

/** CU-21 A4: ya está en el plantel como activo o invitado. → 409 informando el estado vigente. */
export class MiembroYaEnPlantel extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly estado: 'active' | 'invited') {
    super(
      estado === 'active'
        ? 'Este docente ya forma parte del plantel (Activo).'
        : 'Este docente ya tiene una invitación pendiente (Invitado). Podés reenviarla.',
    );
  }
}

/** CU-21 A4: figura revocado; se ofrece "Rehabilitar acceso" (A7). → 409. */
export class MiembroRevocado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Este docente ya perteneció a la institución y figura revocado.');
  }
}

/** CU-21 A4 "Reenviar invitación": solo aplica a invitaciones pendientes. → 409. */
export class InvitacionNoPendiente extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo se puede reenviar una invitación pendiente.');
  }
}

/** CU-21 A5 / RN-21.2: el docente tiene ejemplares físicos en préstamo sin devolver. → 409. */
export class RevocacionConPrestamosAbiertos extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly cantidad: number) {
    super(
      `No se puede revocar a este docente porque tiene ${cantidad} ejemplar(es) en préstamo sin devolver. Registrá primero las devoluciones.`,
    );
  }
}

/** CU-21 A5/A6 / RN-21.3: la institución debe conservar al menos un encargado activo. → 409. */
export class UltimoEncargadoActivo extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La institución debe conservar al menos un Encargado activo. Primero designá otro Encargado.');
  }
}

/** CU-21 A5/A6/A7: la acción no aplica al estado actual del miembro. → 409. */
export class EstadoMiembroNoPermite extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/** CU-21 A3: la invitación no existe, no es del usuario o ya no está pendiente. → 404. */
export class InvitacionNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No encontramos esa invitación pendiente.');
  }
}

/** RN-21.1: el usuario ya tiene una membresía en esa institución (por otra vía). → 409. */
export class YaEsMiembroDeLaInstitucion extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Ya formás parte del plantel de esta institución.');
  }
}

/** CU-16 A7 / RN-08: nivel inexistente o no habilitado para ludotecas B2B. → 422. */
export class NivelNoHabilitadoB2B extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('El módulo de Ludotecas solo admite instituciones de nivel Inicial, Primaria o Secundaria.');
  }
}

/**
 * CU-25 A2 / RN-004: el caller no es encargado (role 'encargado') de la institución —o ni siquiera es
 * miembro— y el inventario institucional no es visible para él. → 404 (regla del proyecto:
 * recurso ajeno se responde como inexistente, nunca 403).
 */
export class InventarioNoVisible extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No tenés permisos para ver el inventario institucional. Contactá a tu encargado');
  }
}

/** CU-25 A7: el producto pedido no está en el inventario de la institución. → 404. */
export class ProductoNoEnInventario extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El producto no está en el inventario de la institución');
  }
}

/**
 * CU-26/CU-27/CU-28 RN-001: el caller no es encargado (role 'encargado') de la institución.
 * → 404 (recurso ajeno, misma regla que InventarioNoVisible).
 */
export class SinPermisosDeEncargado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No tenés permisos de encargado institucional');
  }
}

/** CU-26 A3 / RN-010: el docente destino no está vinculado (activo) a la institución. → 422. */
export class DocenteNoVinculado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El docente seleccionado no pertenece a tu institución');
  }
}

/** CU-26 A1 / RN-005: la cantidad pedida supera las licencias disponibles. → 422. */
export class LicenciasInsuficientes extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(disponibles: number) {
    super(
      `No hay suficientes licencias disponibles para asignar la cantidad solicitada. ` +
        `Licencias disponibles: ${disponibles}`,
    );
  }
}

/** CU-27 A3: el docente no tiene asignación activa del producto. → 404 (lo dice el propio CU). */
export class AsignacionNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El docente seleccionado no tiene asignaciones activas de este producto');
  }
}

/** CU-28 A9: el docente pedido no está vinculado (activo) a la institución. → 404. */
export class DocenteNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El docente no pertenece a tu institución');
  }
}

/** CU-27 A2 / RN-002: la cantidad a revocar supera la cantidad asignada actual. → 422. */
export class CantidadRevocacionInvalida extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(asignadaActual: number) {
    super(
      `La cantidad a revocar no puede superar la cantidad asignada. ` +
        `Cantidad asignada actual: ${asignadaActual}`,
    );
  }
}


/** CU-17 A1: solo el Encargado activo pide cotizaciones. → 403 (mensaje literal del CU). */
export class SoloEncargadoCotiza extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo el Encargado Institucional puede solicitar cotizaciones de suscripción.');
  }
}

/** CU-17 precondición: la institución no tiene niveles B2B declarados (CU-16). → 409. */
export class InstitucionSinNiveles extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Tu institución no tiene niveles educativos declarados. Completalos antes de solicitar una cotización.');
  }
}

/** CU-17 paso 4: el paquete base no existe, está inactivo o no corresponde a los niveles de la escuela. → 422. */
export class PaqueteNoDisponible extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('El paquete base elegido no está disponible para tu institución.');
  }
}

/** CU-17 A4: juegos inexistentes o que pasaron a inactivos; se nombran los que dejaron de estar disponibles. → 422. */
export class JuegosNoDisponibles extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly titulos: string[]) {
    super(
      titulos.length
        ? `Estos juegos dejaron de estar disponibles: ${titulos.join(', ')}. Quitalos o reemplazalos para continuar.`
        : 'Algunos juegos seleccionados no existen. Revisá la composición.',
    );
  }
}

/** CU-17 A5: ya hay una cotización abierta o una suscripción activa; se pide confirmar. → 409. */
export class CotizacionEnCurso extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly numero: number | null) {
    super(
      numero !== null
        ? `Tu institución ya tiene una solicitud en curso #${numero}. ¿Deseás generar una nueva de todas formas?`
        : 'Tu institución ya tiene una suscripción activa. ¿Deseás generar una nueva solicitud de todas formas?',
    );
  }
}

/** CU-33: la cotización no existe (Backoffice). → 404. */
export class CotizacionNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La cotización no existe.');
  }
}

/** CU-33 A5 / RN-33.4: aprobada, rechazada o vencida → solo lectura. → 409. */
export class CotizacionNoEditable extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly estado: string) {
    const como: Record<string, string> = { approved: 'aprobada', rejected: 'rechazada', expired: 'vencida' };
    super(`La cotización ya está ${como[estado] ?? estado} y no puede modificarse.`);
  }
}

/** CU-33 A6: vigencia anterior a hoy. → 422. */
export class VigenciaInvalida extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('La fecha de validez debe ser igual o posterior a hoy.');
  }
}

/**
 * CU-33 A2: la cantidad cotizada supera las copias en depósito. Advertencia NO bloqueante: se
 * emite igual si el Administrador confirma (Acalud puede abastecerse en CU-31). → 409.
 */
export class FlotaInsuficiente extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly faltantes: { titulo: string; faltan: number }[]) {
    super(faltantes.map((f) => `Faltan ${f.faltan} ejemplares en depósito de ${f.titulo} para cubrir este presupuesto.`).join(' '));
  }
}

/** CU-33 A7: falló el motor de PDF o el almacenamiento. Rollback completo. → 503. */
export class PdfNoGenerado extends ErrorDeDominio {
  readonly clase = 'INVARIANT' as const;
  override readonly retryable = true;
  constructor() {
    super('No pudimos generar el PDF del presupuesto en este momento. Intentá nuevamente');
  }
}

/** CU-33 A4: el Backoffice solo rechaza solicitudes todavía no cotizadas (requested → rejected). → 409. */
export class SoloSolicitadasSeRechazan extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo se pueden rechazar solicitudes en estado Solicitada.');
  }
}

/** CU-33 A5: "Duplicar como nueva cotización" se ofrece para presupuestos vencidos. → 409. */
export class SoloVencidasSeDuplican extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo se pueden duplicar cotizaciones vencidas.');
  }
}

/** CU-33 RNF-02: la cotización existe pero todavía no tiene un presupuesto emitido. → 404. */
export class PresupuestoSinPdf extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Esta cotización todavía no tiene un presupuesto emitido.');
  }
}

/** CU-33 RNF-02: el PDF solo lo descargan el Administrador y los encargados de la institución. → 403. */
export class SoloEncargadoDescargaPresupuesto extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo el Encargado Institucional puede descargar el presupuesto.');
  }
}

/** CU-18 A1: solo el Encargado activo aprueba presupuestos y registra pagos. → 403. */
export class SoloEncargadoApruebaPresupuesto extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo el Encargado Institucional está habilitado para aprobar presupuestos y registrar pagos.');
  }
}

/** CU-18 A4 / RN-03: no se aprueba sin aceptar el comodato. → 422. */
export class ComodatoNoAceptado extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('Para aprobar el presupuesto tenés que aceptar las condiciones del comodato.');
  }
}

/** CU-18 A4 / RNF-02: falta el comprobante, no es PDF/JPG/PNG real o supera el tamaño. → 422. */
export class ComprobanteInvalido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(motivo: string) {
    super(motivo);
  }
}

/** CU-18 A2 / RN-18.1: la vigencia pasó. Mensaje literal del CU. → 409. */
export class PresupuestoVencido extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly fecha: string) {
    super(`Este presupuesto venció el ${fecha}. Podés solicitar una actualización de cotización.`);
  }
}

/** CU-18 A5 / RN-18.2: ya aprobado, rechazado o con suscripción (doble envío). → 409. */
export class PresupuestoYaProcesado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly estado: string) {
    const como: Record<string, string> = { approved: 'aprobado', rejected: 'rechazado', expired: 'vencido', requested: 'en preparación' };
    super(`Este presupuesto ya está ${como[estado] ?? estado}: no se puede volver a procesar.`);
  }
}

/** CU-18 A7: falló el almacenamiento del comprobante. Rollback completo, se puede reintentar. → 503. */
export class ComprobanteNoAlmacenado extends ErrorDeDominio {
  readonly clase = 'INVARIANT' as const;
  override readonly retryable = true;
  constructor() {
    super('No pudimos guardar el comprobante en este momento. Intentá nuevamente.');
  }
}

/** CU-18 A6: Mercado Pago no respondió al crear la preferencia. → 503. */
export class PagoOnlineNoDisponible extends ErrorDeDominio {
  readonly clase = 'INVARIANT' as const;
  override readonly retryable = true;
  constructor() {
    super('No pudimos iniciar el pago con Mercado Pago. Intentá nuevamente o elegí transferencia u orden de compra.');
  }
}

/** CU-37 A1: solo el Encargado activo consulta la suscripción y los pagos. → 403. */
export class SoloEncargadoVeSuscripcion extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo el Encargado Institucional puede consultar la suscripción y los pagos.');
  }
}

/** CU-37 visor de comprobante: el pago no tiene archivo (ej. Mercado Pago). → 404. */
export class PagoSinComprobante extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Este pago no tiene un comprobante adjunto.');
  }
}

/** CU-37 A6: el estado de la suscripción no admite informar pagos. → 409. */
export class SuscripcionNoAdmitePagos extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly estado: string | null) {
    const porEstado: Record<string, string> = {
      pending_payment: 'Tu suscripción está esperando la validación del pago inicial por Acalud: todavía no corresponde informar una renovación.',
      cancellation_requested: 'La baja de la suscripción está en curso: no corresponde informar pagos.',
      retrieving: 'La baja de la suscripción está en curso: no corresponde informar pagos.',
      closed: 'La suscripción está finalizada: no corresponde informar pagos.',
      cancelled: 'La suscripción está finalizada: no corresponde informar pagos.',
    };
    super(estado === null ? 'Tu institución no tiene una suscripción.' : (porEstado[estado] ?? 'La suscripción no admite informar pagos en este momento.'));
  }
}

/** CU-37 A4 / RN-37.2: ya hay un comprobante vigente para ese período (ej. doble envío). → 409. */
export class ComprobanteYaInformado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly estado: 'pending_review' | 'approved') {
    super(`Ya informaste un comprobante para este período y está ${estado === 'approved' ? 'aprobado' : 'en revisión'}.`);
  }
}

/** CU-37 A5: solo se reemplazan comprobantes rechazados. → 409. */
export class PagoNoReemplazable extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo se puede reemplazar un comprobante rechazado.');
  }
}

/** CU-34: la suscripción no existe (Backoffice). → 404. */
export class SuscripcionNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La suscripción no existe.');
  }
}

/** CU-34 paso 8: la suscripción ya no está pendiente de activación. → 409. */
export class SuscripcionNoActivable extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La suscripción ya no está pendiente de activación.');
  }
}

/** CU-34 RN-34.2: sin pago inicial vigente (en revisión o aprobado) no se activa. → 409. */
export class SinPagoInicialVigente extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El pago inicial está rechazado: hay que esperar el nuevo comprobante de la escuela para activar la suscripción.');
  }
}

/** CU-34 A7: ejemplares que dejaron de estar disponibles (o no existen). → 409. */
export class EjemplaresNoDisponibles extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly codigos: string[]) {
    super(
      codigos.length
        ? `Estos ejemplares ya no están disponibles en depósito: ${codigos.join(', ')}. Reemplazalos por otros.`
        : 'Algunos ejemplares elegidos no existen. Revisá la selección.',
    );
  }
}

/** CU-34 A2 / RN-34.2: no alcanzan los ejemplares en depósito para algún juego. → 409. */
export class FlotaInsuficienteParaActivar extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly faltantes: { titulo: string; faltan: number }[]) {
    super(
      faltantes.map((f) => `Faltan ${f.faltan} ${f.faltan === 1 ? 'ejemplar' : 'ejemplares'} en depósito de ${f.titulo}.`).join(' ') +
        ' Ingresá un lote o reasigná stock B2C en Inventario.',
    );
  }
}

/** CU-34 paso 7 / RN-34.2: la selección no coincide exactamente con lo pactado. → 422. */
export class SeleccionNoCoincide extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/** CU-34 A2 / A6: solo se revisa un comprobante pendiente de revisión. → 409. */
export class PagoNoRevisable extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Este pago ya fue revisado.');
  }
}

/** CU-34 A6: el pago inicial se aprueba al activar la suscripción (pasos 6–11), no como renovación. → 409. */
export class PagoInicialSeApruebaAlActivar extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El pago inicial se aprueba al activar la suscripción, asignando los ejemplares.');
  }
}

/** CU-34 A6: solo una suscripción activa pasa a mora. → 409. */
export class SuscripcionNoPasaAMora extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo una suscripción activa puede pasar a mora.');
  }
}

/** CU-34: el ticket no existe. → 404. */
export class TicketNoEncontrado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El ticket no existe.');
  }
}

/** CU-34 A3 / A4 / A5: la operación no corresponde al tipo o al estado del ticket. → 409. */
export class OperacionDeTicketInvalida extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/** CU-34 A5 / RN-11: no se cierra con ítems sin verificar o ejemplares todavía vinculados. → 409. */
export class ActaIncompleta extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly items: number, readonly ejemplares: number) {
    const partes = [
      items > 0 ? `${items} ${items === 1 ? 'ítem del acta sin verificar' : 'ítems del acta sin verificar'}` : null,
      ejemplares > 0 ? `${ejemplares} ${ejemplares === 1 ? 'ejemplar todavía vinculado' : 'ejemplares todavía vinculados'} a la suscripción` : null,
    ].filter(Boolean);
    super(`No se puede cerrar la suscripción: restan conciliar ${partes.join(' y ')}.`);
  }
}

/** CU-22 A1: la membresía no está activa (invitación pendiente o revocada). → 403. */
export class MembresiaNoActiva extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly estado: 'invited' | 'revoked') {
    super(
      estado === 'invited'
        ? 'Tenés una invitación pendiente a esta escuela: aceptala para ver la ludoteca.'
        : 'Tu acceso a la ludoteca de esta escuela fue dado de baja.',
    );
  }
}

/** CU-23 A1 / RN-04: solo el Encargado de Ludoteca registra salidas físicas. → 403. */
export class SoloEncargadoPresta extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo el Encargado de Ludoteca puede registrar salidas físicas.');
  }
}

/** CU-23 A1: la suscripción no está activa (informa el estado vigente). → 409. */
export class PrestamosSuspendidos extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly estado: string | null) {
    const porEstado: Record<string, string> = {
      pending_payment: 'la suscripción todavía está pendiente de activación',
      past_due: 'la suscripción está en mora',
      cancellation_requested: 'la baja de la suscripción está en curso',
      retrieving: 'se están retirando los ejemplares',
      closed: 'la suscripción está cerrada',
      cancelled: 'la suscripción está cancelada',
    };
    super(`No se pueden registrar préstamos: ${estado === null ? 'la escuela no tiene una ludoteca activa' : (porEstado[estado] ?? 'la suscripción no está activa')}.`);
  }
}

/** CU-23 A4: el docente elegido no tiene acceso activo. Mensaje literal del CU. → 422. */
export class DocenteSinAccesoActivo extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('El docente seleccionado no posee acceso activo en la institución. Verificá su estado en el Plantel Docente.');
  }
}

/** CU-23 A3 / RN-04 / RN-23.1: el ejemplar ya no está en estantería. Mensaje literal del CU. → 409. */
export class EjemplarNoDisponibleParaPrestamo extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El ejemplar seleccionado ya no se encuentra disponible en estantería. Elegí otra copia disponible.');
  }
}

/** CU-23 A2: ejemplar con faltante menor; requiere confirmación explícita. → 409. */
export class EjemplarIncompleto extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly nota: string | null) {
    super(`El ejemplar tiene un faltante menor${nota ? `: ${nota}` : ''}. ¿Lo entregás igual o elegís otro ejemplar íntegro del mismo título?`);
  }
}

/** CU-24 A1 / RN-04: solo el Encargado de Ludoteca registra devoluciones físicas. → 403. */
export class SoloEncargadoRecibeDevoluciones extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo el Encargado de Ludoteca puede registrar devoluciones físicas.');
  }
}

/** CU-24 A3: el préstamo ya estaba devuelto (doble envío). Mensaje literal del CU. → 409. */
export class PrestamoYaDevuelto extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly fecha: string) {
    super(`Este préstamo ya fue registrado como devuelto el ${fecha}.`);
  }
}

/** CU-24 A4: con faltantes o daño, las observaciones son obligatorias (10+ caracteres). Literal. → 422. */
export class ObservacionesDevolucionFaltantes extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('Detallá qué piezas faltan o qué daño presenta el ejemplar para el seguimiento patrimonial.');
  }
}

// ── CU-25 (v2) · Cuestionario del Proyecto Institucional ─────────────────────────────────────

/** CU-25 A1. */
export class SoloEncargadoParametrizaPi extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo el Encargado Institucional puede parametrizar el seguimiento del PI.');
  }
}

/** Un error de la plantilla, señalando el campo (índice) cuando corresponde. */
export interface ErrorCampoPi {
  campo: number | null;
  mensaje: string;
}

/** CU-25 A4 · RN-02: etiqueta con datos personales o clínicos de alumnos. */
export class CampoPiProhibido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly campos: number[]) {
    super(
      'Por normativa educativa (Decreto 2299/11) y Ley 25.326 no está permitido recabar datos personales ni diagnósticos clínicos de estudiantes. Reformulá la pregunta a nivel grupal/curso.',
    );
  }
}

/** CU-25 A5: errores estructurales (título, claves duplicadas, opciones, declaración). */
export class PlantillaPiInvalida extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly errores: ErrorCampoPi[]) {
    super(errores.map((e) => e.mensaje).join(' '));
  }
}

/** CU-25 A7: otro Encargado publicó una versión mientras se editaba. */
export class VersionPiDesactualizada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly vigente: number) {
    super(`Otro Encargado publicó la versión v${vigente} del cuestionario mientras editabas. Refrescá para ver los cambios y volvé a intentarlo.`);
  }
}

/** CU-25 A6: versión inexistente o de otra escuela. */
export class VersionPiNoEncontrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No encontramos esa versión del cuestionario.');
  }
}

// ── CU-26 (v2) · Cargar Sesión Áulica ───────────────────────────────────────────────────────

/** CU-26 A1: el docente todavía no retiró ningún juego. */
export class SinPrestamosParaSesion extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Todavía no tenés juegos retirados de la ludoteca para registrar una sesión. Consultá los títulos disponibles y pedí tu primer préstamo al Encargado.');
  }
}

/** CU-26 A6: suscripción cerrada, solo lectura. */
export class CargaSesionesCerrada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La suscripción de este préstamo ya está cerrada: no se pueden cargar sesiones nuevas. Podés consultar tus sesiones registradas.');
  }
}

/** CU-26 RN-26.1: el préstamo no existe, es de otra escuela o de otro docente. */
export class PrestamoNoPropio extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo podés cargar sesiones sobre préstamos de juegos que retiraste vos.');
  }
}

/** CU-26 A3: núcleo o respuestas inválidos, con el error de cada campo. */
export class SesionInvalida extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly errores: { campo: string | null; mensaje: string }[]) {
    super(errores.map((e) => e.mensaje).join(' '));
  }
}

/** CU-26 paso 7: la versión del cuestionario no es de esta escuela. */
export class CuestionarioSesionInvalido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('El cuestionario de la sesión no corresponde a tu escuela. Refrescá el formulario.');
  }
}

// ── CU-27 (v2) · Ver Mis Sesiones ─────────────────────────────────────────────────────────────

/** CU-27 A1 / RN-27.1: la sesión es de otro docente o de otra escuela. */
export class SesionDeOtroDocente extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No tenés permisos para visualizar esta sesión.');
  }
}

/** CU-27 A3. */
export class RangoFechasInvertido extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor() {
    super('La fecha inicial no puede ser posterior a la fecha final');
  }
}

/** CU-27 paso 6: id de sesión inexistente. */
export class SesionInexistente extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No encontramos esa sesión.');
  }
}

// ── CU-28 (v2) · Dashboard y Reportes del PI ──────────────────────────────────────────────────

/** CU-28 A1. */
export class DashboardSoloEncargado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El Dashboard Institucional está reservado al Encargado de Ludoteca / Equipo Directivo. Podés consultar tu historial personal en Mis Sesiones.');
  }
}

// ── CU-29 (v2) · Exportar Reporte del PI ──────────────────────────────────────────────────────

/** CU-29 A1. */
export class ExportarSoloEncargado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No tenés permisos para exportar reportes institucionales');
  }
}

/** CU-29 A2. */
export class ReportePiSinDatos extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('No hay datos para exportar con los filtros actuales. Ajustá el período o los criterios de búsqueda.');
  }
}

/** CU-29 A3 (decisión del usuario, 2026-12-04: avisar y sugerir acotar). */
export class VolumenExportacionExcedido extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly sesiones: number) {
    super(
      `El reporte tiene ${sesiones.toLocaleString('es-AR')} sesiones y supera el máximo de 5.000 para generarlo en el momento. Acotá el rango de fechas por ciclo lectivo o cuatrimestre y volvé a exportar.`,
    );
  }
}

/** CU-29 A5. */
export class FalloGeneracionReporte extends ErrorDeDominio {
  readonly clase = 'INVARIANT' as const;
  constructor() {
    super('No pudimos generar el archivo en este momento. Intentá nuevamente o probá con el otro formato.');
  }
}

// ── CU-19 (v2) · Solicitar Mantenimiento, Reposición o Jornada Especial ────────────────────────

/** CU-19 A1 (rol). */
export class SoloEncargadoSolicitaServicio extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo el Encargado de Ludoteca puede abrir solicitudes de servicio.');
  }
}

const ESTADO_ABONO: Record<string, string> = {
  pending_payment: 'pendiente de pago',
  past_due: 'en mora',
  cancellation_requested: 'con baja solicitada',
  retrieving: 'en retiro de ejemplares',
  closed: 'cerrada',
  cancelled: 'cancelada',
};

/** CU-19 A1 (suscripción no activa): informa el estado vigente del abono. */
export class ServicioSinSuscripcionActiva extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly estado: string | null) {
    super(
      estado === null
        ? 'La escuela no tiene una ludoteca activa: no se pueden abrir solicitudes de servicio.'
        : `No se pueden abrir solicitudes de servicio: la suscripción está ${ESTADO_ABONO[estado] ?? estado}.`,
    );
  }
}

/** CU-19 A3. */
export class EjemplarPrestadoNoAdmiteTicket extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Primero debés registrar la devolución física del ejemplar en la ludoteca antes de reportar su mantenimiento o reposición');
  }
}

/** CU-19 precondición: el ejemplar no está en la estantería de la escuela. */
export class EjemplarFueraDeEstanteria extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('El ejemplar no está en la estantería de la escuela: no se puede abrir una solicitud sobre él.');
  }
}

const ESTADO_TICKET: Record<string, string> = { open: 'abierta', scheduled: 'agendada', in_progress: 'en curso' };

/** CU-19 A4 / RN-19.3: ya hay un ticket activo de mantenimiento o reposición sobre el ejemplar. */
export class TicketActivoExistente extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly numero: number, readonly estado: string) {
    super(`Este ejemplar ya tiene la solicitud #${numero} (${ESTADO_TICKET[estado] ?? estado}). Consultala en el listado de solicitudes.`);
  }
}

/** CU-19 A5. */
export class CupoJornadasAgotado extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Tu plan actual no cuenta con jornadas especiales disponibles en este período. Podés enviar la solicitud para que Acalud cotice una jornada adicional o consultar una ampliación.');
  }
}

/** CU-19 A6: datos incompletos o fecha inválida, con el error de cada campo. */
export class SolicitudInvalida extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly errores: { campo: string | null; mensaje: string }[]) {
    super(errores.map((e) => e.mensaje).join(' '));
  }
}

// ── CU-20 (v2) · Solicitar Cancelación de Suscripción ─────────────────────────────────────────

/** CU-20 A1. */
export class SoloEncargadoCancela extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo el Encargado Institucional puede solicitar la cancelación del servicio.');
  }
}

/** CU-20 precondición: la escuela no tiene suscripción. */
export class SinSuscripcionParaCancelar extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La escuela no tiene una suscripción para cancelar.');
  }
}

/** CU-20 A2: ya hay un proceso de baja en curso. */
export class BajaEnCurso extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor(readonly numero: number | null) {
    super(`Ya existe un proceso de baja en curso${numero ? ` (Ticket #${numero})` : ''}.`);
  }
}

/** CU-20 A2: la suscripción ya fue finalizada. */
export class SuscripcionFinalizada extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La suscripción ya fue finalizada.');
  }
}

/** CU-20 A2: pendiente de pago → se ofrece cancelar el alta, sin acta. */
export class AltaPendienteNoSeCancelaConActa extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('La suscripción todavía está pendiente de pago y no tiene ejemplares asignados: podés cancelar el alta pendiente sin acta de recupero.');
  }
}

/** CU-20 A2: cancelar el alta solo aplica a una suscripción pendiente de pago. */
export class NoEsAltaPendiente extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Solo se puede cancelar el alta de una suscripción pendiente de pago.');
  }
}

/** CU-20 A3 / RN-20.1. */
export class PrestamosAbiertosImpidenBaja extends ErrorDeDominio {
  readonly clase = 'BUSINESS_RULE' as const;
  constructor() {
    super('Para iniciar la cancelación primero debés registrar la devolución física de todos los ejemplares prestados a docentes');
  }
}

/** CU-20 A5: datos incompletos o fecha inválida, con el error de cada campo. */
export class CancelacionInvalida extends ErrorDeDominio {
  readonly clase = 'VALIDATION' as const;
  constructor(readonly errores: { campo: string; mensaje: string }[]) {
    super(errores.map((e) => e.mensaje).join(' '));
  }
}
