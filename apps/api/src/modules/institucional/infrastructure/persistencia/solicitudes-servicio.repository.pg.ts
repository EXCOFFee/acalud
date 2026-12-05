import type { PoolClient } from 'pg';
import type {
  CupoJornadas,
  EjemplarBloqueado,
  EjemplarParaServicio,
  EstadoTicket,
  SolicitudesServicioRepository,
  TicketDeEscuela,
  TipoSolicitud,
} from '../../domain/ports/solicitudes-servicio.repository';

const FECHA = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;
const HOY_AR = `(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date`;
const ACTIVOS = `('open', 'scheduled', 'in_progress')`;

export class SolicitudesServicioRepositoryPg implements SolicitudesServicioRepository {
  constructor(private readonly client: PoolClient) {}

  async ejemplares(suscripcionId: string): Promise<EjemplarParaServicio[]> {
    const r = await this.client.query<{
      id: string;
      asset_code: string;
      name: string;
      condition_status: string;
      location_status: string;
      ticket_number: string | null;
      ticket_status: EstadoTicket | null;
    }>(
      `SELECT pc.id, pc.asset_code, p.name, pc.condition_status, pc.location_status, t.ticket_number, t.status AS ticket_status
         FROM physical_copies pc
         JOIN products p ON p.id = pc.product_id
         LEFT JOIN service_tickets t ON t.physical_copy_id = pc.id AND t.ticket_type IN ('maintenance', 'replacement') AND t.status IN ${ACTIVOS}
        WHERE pc.current_subscription_id = $1
        ORDER BY lower(p.name), pc.asset_code`,
      [suscripcionId],
    );
    return r.rows.map((x) => ({
      id: x.id,
      codigo: x.asset_code,
      titulo: x.name,
      condicion: x.condition_status,
      ubicacion: x.location_status,
      ticketActivo: x.ticket_number === null ? null : { numero: Number(x.ticket_number), estado: x.ticket_status! },
    }));
  }

  async cupo(suscripcionId: string): Promise<CupoJornadas> {
    // Período vigente (V5): el pago aprobado que contiene hoy; si no, el último aprobado; si no hay
    // pagos aprobados, desde el inicio de la suscripción hasta la próxima facturación.
    const r = await this.client.query<{ incluidas: number; desde: string; hasta: string }>(
      `WITH s AS (
         SELECT s.id, q.custom_workshops_qty, COALESCE(s.start_date, s.created_at::date) AS inicio, s.next_billing_date
           FROM subscriptions s JOIN b2b_quotes q ON q.id = s.quote_id WHERE s.id = $1),
       p AS (
         SELECT period_start, period_end FROM subscription_payments
          WHERE subscription_id = $1 AND status = 'approved'
          ORDER BY (period_start <= ${HOY_AR} AND period_end >= ${HOY_AR}) DESC, period_start DESC LIMIT 1)
       SELECT s.custom_workshops_qty AS incluidas,
              ${FECHA('COALESCE((SELECT period_start FROM p), s.inicio)')} AS desde,
              ${FECHA('COALESCE((SELECT period_end FROM p), s.next_billing_date - 1, ' + HOY_AR + ')')} AS hasta
         FROM s`,
      [suscripcionId],
    );
    const f = r.rows[0]!;
    // Por la fecha del pedido (decisión del usuario, 2026-12-05); las fuera de cupo no consumen.
    const u = await this.client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM service_tickets
        WHERE subscription_id = $1 AND ticket_type = 'special_workshop' AND NOT is_over_quota
          AND (created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date BETWEEN $2::date AND $3::date`,
      [suscripcionId, f.desde, f.hasta],
    );
    return { incluidas: f.incluidas, usadas: u.rows[0]!.n, periodo: { desde: f.desde, hasta: f.hasta } };
  }

  async bloquearEjemplar(id: string): Promise<EjemplarBloqueado | null> {
    const r = await this.client.query<{ id: string; current_subscription_id: string | null; asset_code: string; name: string; condition_status: string; location_status: string }>(
      `SELECT pc.id, pc.current_subscription_id, pc.asset_code, p.name, pc.condition_status, pc.location_status
         FROM physical_copies pc JOIN products p ON p.id = pc.product_id WHERE pc.id = $1 FOR UPDATE OF pc`,
      [id],
    );
    const f = r.rows[0];
    return f ? { id: f.id, suscripcionId: f.current_subscription_id, codigo: f.asset_code, titulo: f.name, condicion: f.condition_status, ubicacion: f.location_status } : null;
  }

  async ticketActivo(ejemplarId: string): Promise<{ numero: number; estado: EstadoTicket } | null> {
    const r = await this.client.query<{ ticket_number: string; status: EstadoTicket }>(
      `SELECT ticket_number, status FROM service_tickets
        WHERE physical_copy_id = $1 AND ticket_type IN ('maintenance', 'replacement') AND status IN ${ACTIVOS} LIMIT 1`,
      [ejemplarId],
    );
    const f = r.rows[0];
    return f ? { numero: Number(f.ticket_number), estado: f.status } : null;
  }

  async crear(t: { suscripcionId: string; miembroId: string; ejemplarId: string | null; tipo: TipoSolicitud; descripcion: string; fecha: string | null; fueraDeCupo: boolean }) {
    // SAVEPOINT: si el índice único de ticket activo (RN-19.3) rechaza el insert, se deshace solo
    // este intento y el caso de uso informa A4 sin abortar la transacción.
    await this.client.query('SAVEPOINT ticket');
    try {
      const r = await this.client.query<{ id: string; ticket_number: string }>(
        `INSERT INTO service_tickets (subscription_id, created_by_member_id, physical_copy_id, ticket_type, description, scheduled_date, is_over_quota)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, ticket_number`,
        [t.suscripcionId, t.miembroId, t.ejemplarId, t.tipo, t.descripcion, t.fecha, t.fueraDeCupo],
      );
      await this.client.query('RELEASE SAVEPOINT ticket');
      return { id: r.rows[0]!.id, numero: Number(r.rows[0]!.ticket_number) };
    } catch (e) {
      if ((e as { code?: string }).code === '23505') {
        await this.client.query('ROLLBACK TO SAVEPOINT ticket');
        return null;
      }
      throw e;
    }
  }

  async cambiarCondicion(ejemplarId: string, condicion: 'incomplete' | 'damaged'): Promise<void> {
    await this.client.query(`UPDATE physical_copies SET condition_status = $2 WHERE id = $1`, [ejemplarId, condicion]);
  }

  async ticketsDeEscuela(institucionId: string): Promise<TicketDeEscuela[]> {
    const r = await this.client.query<{
      id: string;
      ticket_number: string;
      ticket_type: TicketDeEscuela['tipo'];
      status: EstadoTicket;
      description: string;
      fecha: string | null;
      is_over_quota: boolean;
      asset_code: string | null;
      name: string | null;
      resolution_notes: string | null;
      created_at: Date;
    }>(
      `SELECT t.id, t.ticket_number, t.ticket_type, t.status, t.description, ${FECHA('t.scheduled_date')} AS fecha, t.is_over_quota,
              pc.asset_code, p.name, t.resolution_notes, t.created_at
         FROM service_tickets t
         JOIN subscriptions s ON s.id = t.subscription_id
         LEFT JOIN physical_copies pc ON pc.id = t.physical_copy_id
         LEFT JOIN products p ON p.id = pc.product_id
        WHERE s.institution_id = $1
        ORDER BY t.created_at DESC
        LIMIT 200`,
      [institucionId],
    );
    return r.rows.map((x) => ({
      id: x.id,
      numero: Number(x.ticket_number),
      tipo: x.ticket_type,
      estado: x.status,
      descripcion: x.description,
      fecha: x.fecha,
      fueraDeCupo: x.is_over_quota,
      ejemplar: x.asset_code === null ? null : { codigo: x.asset_code, titulo: x.name ?? '' },
      notasResolucion: x.resolution_notes,
      creado: x.created_at,
    }));
  }
}
