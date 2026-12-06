import type { Pool, PoolClient } from 'pg';
import type { EstadoPedido, ModalidadEnvio } from '../../domain/pedido';
import type {
  EventoTrackingCacheado,
  HitoAuditado,
  NuevoEventoTracking,
  OrdenParaTracking,
  TrackingRepository,
} from '../../domain/ports/tracking.repository';

type Ejecutor = Pool | PoolClient;

export class TrackingRepositoryPg implements TrackingRepository {
  constructor(private readonly db: Ejecutor) {}

  async buscarOrdenPropia(usuarioId: string, ordenId: string): Promise<OrdenParaTracking | null> {
    const r = await this.db.query<{
      id: string;
      order_number: string;
      status: EstadoPedido;
      shipping_method: ModalidadEnvio;
      tracking_code: string | null;
      shipping_street: string | null;
      shipping_number: string | null;
      shipping_city: string | null;
      shipping_province: string | null;
      shipping_postal_code: string | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, order_number, status, shipping_method, tracking_code, shipping_street, shipping_number,
              shipping_city, shipping_province, shipping_postal_code, created_at, updated_at
         FROM orders WHERE id = $1 AND user_id = $2 AND order_type = 'b2c'::order_type`,
      [ordenId, usuarioId],
    );
    const f = r.rows[0];
    if (!f) return null;
    return {
      id: f.id,
      numero: f.order_number,
      estado: f.status,
      modalidad: f.shipping_method,
      trackingCode: f.tracking_code,
      domicilio: { calle: f.shipping_street, numero: f.shipping_number, localidad: f.shipping_city, provincia: f.shipping_province, codigoPostal: f.shipping_postal_code },
      creadaEn: f.created_at,
      actualizadaEn: f.updated_at,
    };
  }

  async hitosAuditados(ordenId: string): Promise<HitoAuditado[]> {
    const r = await this.db.query<{ action: string; created_at: Date }>(
      `SELECT action, created_at FROM audit_log
        WHERE entity_id = $1
          AND action IN ('order_paid_mp', 'order_transfer_approved', 'order_preparing', 'order_shipped', 'order_delivered',
                         'order_cancelled', 'order_payment_failed_cancelled')
        ORDER BY created_at ASC`,
      [ordenId],
    );
    return r.rows.map((f) => ({ accion: f.action, fecha: f.created_at }));
  }

  async obtenerEventosCacheados(ordenId: string): Promise<EventoTrackingCacheado[]> {
    const r = await this.db.query<{
      status: string;
      location: string | null;
      description: string;
      event_date: Date | null;
      fetched_at: Date;
    }>(
      `SELECT status, location, description, event_date, fetched_at
         FROM order_tracking_events
        WHERE order_id = $1
        ORDER BY event_date ASC NULLS LAST, fetched_at ASC`,
      [ordenId],
    );
    return r.rows.map((f) => ({
      estado: f.status,
      ubicacion: f.location,
      descripcion: f.description,
      fecha: f.event_date,
      fetchedAt: f.fetched_at,
    }));
  }

  // El proveedor devuelve la cronología completa en cada consulta (D-25: la tabla es caché E
  // historial a la vez): se reemplaza el snapshot en vez de acumular filas duplicadas.
  async reemplazarEventos(ordenId: string, eventos: NuevoEventoTracking[]): Promise<void> {
    await this.db.query(`DELETE FROM order_tracking_events WHERE order_id = $1`, [ordenId]);
    for (const evento of eventos) {
      await this.db.query(
        `INSERT INTO order_tracking_events (order_id, status, location, description, event_date)
         VALUES ($1, $2, $3, $4, $5)`,
        [ordenId, evento.estado, evento.ubicacion, evento.descripcion, evento.fecha],
      );
    }
  }
}
