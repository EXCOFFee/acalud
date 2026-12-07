import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../../platform/db/pg.module';
import { AsignarLicencias } from '../application/asignar-licencias';
import { RegistrarInstitucion } from '../application/registrar-institucion';
import { RevocarLicencias } from '../application/revocar-licencias';
import { VerDocentesAsignados } from '../application/ver-docentes-asignados';
import { VerInventario } from '../application/ver-inventario';
import { VerMiInstitucion } from '../application/ver-mi-institucion';
import {
  UOW_INSTITUCIONAL,
  type UnidadDeTrabajoInstitucional,
} from '../domain/ports/institucion.repository';
import { InstitucionesController } from './http/instituciones.controller';
import { UnidadDeTrabajoInstitucionalPg } from './persistencia/unidad-de-trabajo.pg';

import { DocentesController } from './http/docentes.controller';
import { PlantelController } from './http/plantel.controller';
import { InvitacionesController } from './http/invitaciones.controller';
import { CotizacionesController } from './http/cotizaciones.controller';
import { SolicitarCotizacion, VerOpcionesCotizacion } from '../application/cotizaciones';
import {
  DescargarPresupuestoAdmin,
  DescargarPresupuestoEncargado,
  DuplicarCotizacion,
  EmitirPresupuesto,
  PrevisualizarPresupuesto,
  RechazarSolicitudCotizacion,
  VerBandejaCotizaciones,
  VerCotizacionAdmin,
} from '../application/presupuestos';
import type { DatosEmisorAcalud } from '../application/generar-pdf-presupuesto';
import {
  AprobarPresupuestoConComprobante,
  RechazarPresupuestoEncargado,
  VerPresupuestoEncargado,
  VerPresupuestosPorAprobar,
} from '../application/aprobacion';
import { VencerPresupuestos } from '../application/vencer-presupuestos';
import { VencimientoPresupuestosWorker } from './vencimiento-presupuestos.worker';
import type { DatosTransferenciaAcalud } from '../domain/ports/aprobacion.repository';
import { IniciarPagoMercadoPagoB2B, ProcesarPagoMercadoPagoB2B } from '../application/pago-mp-b2b';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../../../platform/pagos/payment-provider.port';
import { WebhookMercadoPagoB2BController } from './http/webhook-mp-b2b.controller';
import { SuscripcionController } from './http/suscripcion.controller';
import { LudotecaController } from './http/ludoteca.controller';
import { PrestamosController } from './http/prestamos.controller';
import { CuestionarioPiController } from './http/cuestionario-pi.controller';
import { SesionesAulicasController } from './http/sesiones-aulicas.controller';
import { DashboardPiController } from './http/dashboard-pi.controller';
import { SolicitudesServicioController } from './http/solicitudes-servicio.controller';
import { CancelacionController } from './http/cancelacion.controller';
import { CancelarAltaPendiente, SolicitarCancelacion, VerCancelacion } from '../application/cancelacion';
import { CrearSolicitudServicio, VerFormularioSolicitud, VerSolicitudesServicio } from '../application/solicitudes-servicio';
import { VerDashboardPi, VerSesionDashboard } from '../application/dashboard-pi';
import { ExportarReportePi } from '../application/exportar-reporte-pi';
import { RegistrarSesionAulica, VerDetalleMiSesion, VerFormularioSesion, VerMisSesiones } from '../application/sesiones-aulicas';
import { PublicarVersionPi, VerCuestionarioPi, VerVersionPi } from '../application/cuestionario-pi';
import { RegistrarDevolucion, RegistrarPrestamo, VerFormularioPrestamo, VerPrestamos } from '../application/prestamos';
import { VerCatalogoLudoteca, VerFichaLudoteca, VerMisEscuelas } from '../application/ludoteca';
import { AdminSuscripcionesController } from './http/admin-suscripciones.controller';
import { AdminTicketsController } from './http/admin-tickets.controller';
import { AdminRecuperosController } from './http/admin-recuperos.controller';
import { CerrarSuscripcionConActa, CoordinarRetiro, VerificarItemActa, VerRecupero, VerRecuperos } from '../application/admin-recuperos';
import {
  AgendarTicket,
  AsignarEjemplarDeReemplazo,
  IniciarTicket,
  ReingresarEjemplarReparado,
  ResolverTicket,
  RetirarEjemplarAMantenimiento,
  VerTicketAdmin,
  VerTicketsAdmin,
} from '../application/admin-tickets';
import {
  ActivarSuscripcion,
  AprobarPagoRenovacion,
  PasarSuscripcionAMora,
  RechazarPagoSuscripcion,
  VerComprobanteAdmin,
  VerFichaSuscripcion,
  VerSuscripcionesAdmin,
} from '../application/admin-suscripciones';
import { InformarPagoSuscripcion, VerComprobantePago, VerEscuelasEncargadas, VerLudoteca } from '../application/suscripcion';
import { STORAGE_PROVIDER, type StorageProvider } from '../../../platform/storage/storage-provider.port';
import { AdminCotizacionesController } from './http/admin-cotizaciones.controller';
import {
  AceptarInvitacion,
  CambiarRolMiembro,
  InvitarMiembro,
  RechazarInvitacion,
  VerMisInvitaciones,
  ReenviarInvitacion,
  RehabilitarMiembro,
  RevocarMiembro,
  VerPlantel,
} from '../application/plantel';
import { VerMisJuegosAsignados } from '../application/ver-mis-juegos-asignados';

/** BC Institucional (CU-23 … CU-33). Composición propia: no reutiliza la UoW de Identidad (ADR-002). */
const EMISOR_ACALUD = Symbol('EmisorAcalud');

/**
 * CU-33 paso 10 · Membrete fiscal del presupuesto. Decisión del usuario (2026-12-03): se carga en
 * las variables de entorno de Render; el PDF muestra solo las que estén definidas.
 */
/**
 * CU-18 paso 6 · CBU / alias / CUIT para transferir. Decisión del usuario (2026-12-03): variables de
 * entorno; el CUIT es el mismo del membrete (ACALUD_CUIT).
 */
function leerTransferenciaAcalud(): DatosTransferenciaAcalud {
  const leer = (clave: string): string | null => process.env[clave]?.trim() || null;
  return { cbu: leer('ACALUD_CBU'), alias: leer('ACALUD_ALIAS'), cuit: leer('ACALUD_CUIT') };
}

function leerEmisorAcalud(): DatosEmisorAcalud {
  const leer = (clave: string): string | null => process.env[clave]?.trim() || null;
  return {
    razonSocial: leer('ACALUD_RAZON_SOCIAL'),
    cuit: leer('ACALUD_CUIT'),
    domicilio: leer('ACALUD_DOMICILIO_FISCAL'),
    condicionIva: leer('ACALUD_CONDICION_IVA'),
  };
}

@Module({
  controllers: [SuscripcionController, LudotecaController, PrestamosController, CuestionarioPiController, SesionesAulicasController, DashboardPiController, SolicitudesServicioController, CancelacionController, InstitucionesController, DocentesController, PlantelController, InvitacionesController, CotizacionesController, AdminCotizacionesController, WebhookMercadoPagoB2BController, AdminSuscripcionesController, AdminTicketsController, AdminRecuperosController],
  providers: [
    {
      provide: UOW_INSTITUCIONAL,
      useFactory: (pool: Pool): UnidadDeTrabajoInstitucional =>
        new UnidadDeTrabajoInstitucionalPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: VencerPresupuestos,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VencerPresupuestos => new VencerPresupuestos(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    VencimientoPresupuestosWorker,
    // CU-17 (v2) · Solicitar cotización B2B.
    {
      provide: VerOpcionesCotizacion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerOpcionesCotizacion => new VerOpcionesCotizacion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: EMISOR_ACALUD,
      useFactory: leerEmisorAcalud,
    },
    {
      provide: PrevisualizarPresupuesto,
      useFactory: (uow: UnidadDeTrabajoInstitucional, emisor: DatosEmisorAcalud): PrevisualizarPresupuesto =>
        new PrevisualizarPresupuesto(uow, emisor),
      inject: [UOW_INSTITUCIONAL, EMISOR_ACALUD],
    },
    {
      provide: EmitirPresupuesto,
      useFactory: (uow: UnidadDeTrabajoInstitucional, storage: StorageProvider, emisor: DatosEmisorAcalud): EmitirPresupuesto =>
        new EmitirPresupuesto(uow, storage, emisor),
      inject: [UOW_INSTITUCIONAL, STORAGE_PROVIDER, EMISOR_ACALUD],
    },
    {
      provide: RechazarSolicitudCotizacion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RechazarSolicitudCotizacion => new RechazarSolicitudCotizacion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: DuplicarCotizacion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): DuplicarCotizacion => new DuplicarCotizacion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: DescargarPresupuestoAdmin,
      useFactory: (uow: UnidadDeTrabajoInstitucional, storage: StorageProvider): DescargarPresupuestoAdmin =>
        new DescargarPresupuestoAdmin(uow, storage),
      inject: [UOW_INSTITUCIONAL, STORAGE_PROVIDER],
    },
    {
      provide: DescargarPresupuestoEncargado,
      useFactory: (uow: UnidadDeTrabajoInstitucional, storage: StorageProvider): DescargarPresupuestoEncargado =>
        new DescargarPresupuestoEncargado(uow, storage),
      inject: [UOW_INSTITUCIONAL, STORAGE_PROVIDER],
    },
    {
      provide: InformarPagoSuscripcion,
      useFactory: (uow: UnidadDeTrabajoInstitucional, storage: StorageProvider): InformarPagoSuscripcion =>
        new InformarPagoSuscripcion(uow, storage),
      inject: [UOW_INSTITUCIONAL, STORAGE_PROVIDER],
    },
    {
      provide: VerRecuperos,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerRecuperos => new VerRecuperos(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerRecupero,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerRecupero => new VerRecupero(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: CoordinarRetiro,
      useFactory: (uow: UnidadDeTrabajoInstitucional): CoordinarRetiro => new CoordinarRetiro(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerificarItemActa,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerificarItemActa => new VerificarItemActa(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: CerrarSuscripcionConActa,
      useFactory: (uow: UnidadDeTrabajoInstitucional): CerrarSuscripcionConActa => new CerrarSuscripcionConActa(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: RetirarEjemplarAMantenimiento,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RetirarEjemplarAMantenimiento => new RetirarEjemplarAMantenimiento(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: AsignarEjemplarDeReemplazo,
      useFactory: (uow: UnidadDeTrabajoInstitucional): AsignarEjemplarDeReemplazo => new AsignarEjemplarDeReemplazo(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: ReingresarEjemplarReparado,
      useFactory: (uow: UnidadDeTrabajoInstitucional): ReingresarEjemplarReparado => new ReingresarEjemplarReparado(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerTicketsAdmin,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerTicketsAdmin => new VerTicketsAdmin(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerTicketAdmin,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerTicketAdmin => new VerTicketAdmin(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: AgendarTicket,
      useFactory: (uow: UnidadDeTrabajoInstitucional): AgendarTicket => new AgendarTicket(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: IniciarTicket,
      useFactory: (uow: UnidadDeTrabajoInstitucional): IniciarTicket => new IniciarTicket(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: ResolverTicket,
      useFactory: (uow: UnidadDeTrabajoInstitucional): ResolverTicket => new ResolverTicket(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: AprobarPagoRenovacion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): AprobarPagoRenovacion => new AprobarPagoRenovacion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: PasarSuscripcionAMora,
      useFactory: (uow: UnidadDeTrabajoInstitucional): PasarSuscripcionAMora => new PasarSuscripcionAMora(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: ActivarSuscripcion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): ActivarSuscripcion => new ActivarSuscripcion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: RechazarPagoSuscripcion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RechazarPagoSuscripcion => new RechazarPagoSuscripcion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerSuscripcionesAdmin,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerSuscripcionesAdmin => new VerSuscripcionesAdmin(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerFichaSuscripcion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerFichaSuscripcion => new VerFichaSuscripcion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerComprobanteAdmin,
      useFactory: (uow: UnidadDeTrabajoInstitucional, storage: StorageProvider): VerComprobanteAdmin => new VerComprobanteAdmin(uow, storage),
      inject: [UOW_INSTITUCIONAL, STORAGE_PROVIDER],
    },
    {
      provide: VerFormularioPrestamo,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerFormularioPrestamo => new VerFormularioPrestamo(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: RegistrarPrestamo,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RegistrarPrestamo => new RegistrarPrestamo(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerPrestamos,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerPrestamos => new VerPrestamos(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: RegistrarDevolucion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RegistrarDevolucion => new RegistrarDevolucion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerCuestionarioPi,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerCuestionarioPi => new VerCuestionarioPi(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerVersionPi,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerVersionPi => new VerVersionPi(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: PublicarVersionPi,
      useFactory: (uow: UnidadDeTrabajoInstitucional): PublicarVersionPi => new PublicarVersionPi(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerFormularioSesion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerFormularioSesion => new VerFormularioSesion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: RegistrarSesionAulica,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RegistrarSesionAulica => new RegistrarSesionAulica(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerFormularioSolicitud,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerFormularioSolicitud => new VerFormularioSolicitud(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: CrearSolicitudServicio,
      useFactory: (uow: UnidadDeTrabajoInstitucional): CrearSolicitudServicio => new CrearSolicitudServicio(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerSolicitudesServicio,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerSolicitudesServicio => new VerSolicitudesServicio(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerCancelacion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerCancelacion => new VerCancelacion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: SolicitarCancelacion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): SolicitarCancelacion => new SolicitarCancelacion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: CancelarAltaPendiente,
      useFactory: (uow: UnidadDeTrabajoInstitucional): CancelarAltaPendiente => new CancelarAltaPendiente(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerDashboardPi,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerDashboardPi => new VerDashboardPi(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: ExportarReportePi,
      useFactory: (uow: UnidadDeTrabajoInstitucional): ExportarReportePi => new ExportarReportePi(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerSesionDashboard,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerSesionDashboard => new VerSesionDashboard(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerMisSesiones,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerMisSesiones => new VerMisSesiones(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerDetalleMiSesion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerDetalleMiSesion => new VerDetalleMiSesion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerMisEscuelas,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerMisEscuelas => new VerMisEscuelas(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerCatalogoLudoteca,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerCatalogoLudoteca => new VerCatalogoLudoteca(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerFichaLudoteca,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerFichaLudoteca => new VerFichaLudoteca(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerEscuelasEncargadas,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerEscuelasEncargadas => new VerEscuelasEncargadas(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerLudoteca,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerLudoteca => new VerLudoteca(uow, leerTransferenciaAcalud()),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerComprobantePago,
      useFactory: (uow: UnidadDeTrabajoInstitucional, storage: StorageProvider): VerComprobantePago => new VerComprobantePago(uow, storage),
      inject: [UOW_INSTITUCIONAL, STORAGE_PROVIDER],
    },
    {
      provide: IniciarPagoMercadoPagoB2B,
      useFactory: (uow: UnidadDeTrabajoInstitucional, pagos: PaymentProvider): IniciarPagoMercadoPagoB2B =>
        new IniciarPagoMercadoPagoB2B(uow, pagos, {
          // Mismas fuentes que el checkout B2C (payment-provider.factory).
          apiBaseUrl: process.env.RENDER_EXTERNAL_URL ?? process.env.API_BASE_URL ?? 'http://localhost:3000',
          webBaseUrl: process.env.WEB_BASE_URL ?? 'http://localhost:3001',
        }),
      inject: [UOW_INSTITUCIONAL, PAYMENT_PROVIDER],
    },
    {
      provide: ProcesarPagoMercadoPagoB2B,
      useFactory: (uow: UnidadDeTrabajoInstitucional, pagos: PaymentProvider): ProcesarPagoMercadoPagoB2B =>
        new ProcesarPagoMercadoPagoB2B(uow, pagos),
      inject: [UOW_INSTITUCIONAL, PAYMENT_PROVIDER],
    },
    {
      provide: RechazarPresupuestoEncargado,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RechazarPresupuestoEncargado => new RechazarPresupuestoEncargado(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: AprobarPresupuestoConComprobante,
      useFactory: (uow: UnidadDeTrabajoInstitucional, storage: StorageProvider): AprobarPresupuestoConComprobante =>
        new AprobarPresupuestoConComprobante(uow, storage),
      inject: [UOW_INSTITUCIONAL, STORAGE_PROVIDER],
    },
    {
      provide: VerPresupuestosPorAprobar,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerPresupuestosPorAprobar => new VerPresupuestosPorAprobar(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerPresupuestoEncargado,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerPresupuestoEncargado =>
        new VerPresupuestoEncargado(uow, leerTransferenciaAcalud()),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerBandejaCotizaciones,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerBandejaCotizaciones => new VerBandejaCotizaciones(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerCotizacionAdmin,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerCotizacionAdmin => new VerCotizacionAdmin(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: SolicitarCotizacion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): SolicitarCotizacion => new SolicitarCotizacion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    // CU-21 (v2) · Plantel docente.
    {
      provide: VerPlantel,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerPlantel => new VerPlantel(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: InvitarMiembro,
      useFactory: (uow: UnidadDeTrabajoInstitucional): InvitarMiembro => new InvitarMiembro(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: ReenviarInvitacion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): ReenviarInvitacion => new ReenviarInvitacion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: RevocarMiembro,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RevocarMiembro => new RevocarMiembro(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: CambiarRolMiembro,
      useFactory: (uow: UnidadDeTrabajoInstitucional): CambiarRolMiembro => new CambiarRolMiembro(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerMisInvitaciones,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerMisInvitaciones => new VerMisInvitaciones(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: AceptarInvitacion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): AceptarInvitacion => new AceptarInvitacion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: RechazarInvitacion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RechazarInvitacion => new RechazarInvitacion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: RehabilitarMiembro,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RehabilitarMiembro => new RehabilitarMiembro(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: RegistrarInstitucion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RegistrarInstitucion =>
        new RegistrarInstitucion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerInventario,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerInventario => new VerInventario(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: AsignarLicencias,
      useFactory: (uow: UnidadDeTrabajoInstitucional): AsignarLicencias =>
        new AsignarLicencias(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: RevocarLicencias,
      useFactory: (uow: UnidadDeTrabajoInstitucional): RevocarLicencias =>
        new RevocarLicencias(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerDocentesAsignados,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerDocentesAsignados =>
        new VerDocentesAsignados(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerMiInstitucion,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerMiInstitucion => new VerMiInstitucion(uow),
      inject: [UOW_INSTITUCIONAL],
    },
    {
      provide: VerMisJuegosAsignados,
      useFactory: (uow: UnidadDeTrabajoInstitucional): VerMisJuegosAsignados =>
        new VerMisJuegosAsignados(uow),
      inject: [UOW_INSTITUCIONAL],
    },
  ],
})
export class InstitucionalModule {}

