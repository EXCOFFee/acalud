import { CotizacionNoEncontrada } from '../domain/errores';
import type { UnidadDeTrabajoInstitucional } from '../domain/ports/institucion.repository';
import type { DetalleCotizacion, FiltroBandeja, FilaBandeja } from '../domain/ports/presupuestos.repository';

/**
 * CU-33 pasos 1–3 · Bandeja de cotizaciones B2B del Backoffice, filtrable por estado,
 * institución y fecha, con las solicitudes 'requested' destacadas primero. El rol admin lo
 * exige el guard del controller (paso 2 / A1).
 */
export class VerBandejaCotizaciones {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(filtro: FiltroBandeja): Promise<{ filas: FilaBandeja[]; total: number }> {
    return this.uow.transaccion((repos) => repos.presupuestos.listar(filtro));
  }
}

/**
 * CU-33 pasos 4–5 · Contexto del editor del presupuesto: datos institucionales de solo
 * lectura, paquete base de referencia, composición con disponibilidad de flota en depósito
 * (A2, informativa — RN-33.3: no reserva nada) y las condiciones económicas actuales.
 */
export class VerCotizacionAdmin {
  constructor(private readonly uow: UnidadDeTrabajoInstitucional) {}

  async ejecutar(cotizacionId: string): Promise<DetalleCotizacion> {
    return this.uow.transaccion(async (repos) => {
      const detalle = await repos.presupuestos.detalle(cotizacionId);
      if (detalle === null) throw new CotizacionNoEncontrada();
      return detalle;
    });
  }
}
