import type { Pool } from 'pg';
import type {
  ReposInstitucional,
  UnidadDeTrabajoInstitucional,
} from '../../domain/ports/institucion.repository';
import {
  AsignacionRepositoryPg,
  NotificacionesInstitucionalPg,
  OutboxInstitucionalPg,
} from './asignacion.repository.pg';
import { DocentesRepositoryPg } from './docentes.repository.pg';
import { AuditoriaInstitucionalPg, InstitucionRepositoryPg } from './institucion.repository.pg';
import { InventarioRepositoryPg } from './inventario.repository.pg';
import { PlantelRepositoryPg } from './plantel.repository.pg';
import { CotizacionesRepositoryPg } from './cotizaciones.repository.pg';
import { PresupuestosRepositoryPg } from './presupuestos.repository.pg';
import { AprobacionRepositoryPg } from './aprobacion.repository.pg';
import { SuscripcionRepositoryPg } from './suscripcion.repository.pg';
import { AdminSuscripcionesRepositoryPg } from './admin-suscripciones.repository.pg';
import { AdminTicketsRepositoryPg } from './admin-tickets.repository.pg';
import { AdminRecuperosRepositoryPg } from './admin-recuperos.repository.pg';
import { LudotecaRepositoryPg } from './ludoteca.repository.pg';
import { CuestionarioPiRepositoryPg } from './cuestionario-pi.repository.pg';
import { SesionesAulicasRepositoryPg } from './sesiones-aulicas.repository.pg';
import { DashboardPiRepositoryPg } from './dashboard-pi.repository.pg';
import { SolicitudesServicioRepositoryPg } from './solicitudes-servicio.repository.pg';
import { CancelacionRepositoryPg } from './cancelacion.repository.pg';
import { PrestamosRepositoryPg } from './prestamos.repository.pg';

/**
 * Unit of Work del BC Institucional. Propia del módulo por la regla de fronteras (ADR-002):
 * compartir una con Identidad obligaría a cada contexto a conocer el interior del otro.
 */
export class UnidadDeTrabajoInstitucionalPg implements UnidadDeTrabajoInstitucional {
  constructor(private readonly pool: Pool) {}

  async transaccion<T>(fn: (repos: ReposInstitucional) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const resultado = await fn({
        instituciones: new InstitucionRepositoryPg(client),
        inventario: new InventarioRepositoryPg(client),
        asignaciones: new AsignacionRepositoryPg(client),
        docentes: new DocentesRepositoryPg(client),
        notificaciones: new NotificacionesInstitucionalPg(client),
        outbox: new OutboxInstitucionalPg(client),
        auditoria: new AuditoriaInstitucionalPg(client),
        plantel: new PlantelRepositoryPg(client),
        cotizaciones: new CotizacionesRepositoryPg(client),
        presupuestos: new PresupuestosRepositoryPg(client),
        aprobacion: new AprobacionRepositoryPg(client),
        suscripcion: new SuscripcionRepositoryPg(client),
        adminSuscripciones: new AdminSuscripcionesRepositoryPg(client),
        adminTickets: new AdminTicketsRepositoryPg(client),
        adminRecuperos: new AdminRecuperosRepositoryPg(client),
        ludoteca: new LudotecaRepositoryPg(client),
        prestamos: new PrestamosRepositoryPg(client),
        cuestionarioPi: new CuestionarioPiRepositoryPg(client),
        sesionesAulicas: new SesionesAulicasRepositoryPg(client),
        dashboardPi: new DashboardPiRepositoryPg(client),
        solicitudesServicio: new SolicitudesServicioRepositoryPg(client),
        cancelacion: new CancelacionRepositoryPg(client),
      });
      await client.query('COMMIT');
      return resultado;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
