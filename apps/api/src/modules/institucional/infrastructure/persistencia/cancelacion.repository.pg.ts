import type { PoolClient } from 'pg';
import type {
  CancelacionRepository,
  EjemplarARestituir,
  PrestamoPendiente,
  RetiroVigente,
  SuscripcionParaBaja,
} from '../../domain/ports/cancelacion.repository';
import type { EstadoSuscripcion } from '../../domain/ports/suscripcion.repository';

const SELECT = `SELECT s.id, s.status, s.billing_cycle, to_char(s.next_billing_date, 'YYYY-MM-DD') AS proximo, q.quote_number
                  FROM subscriptions s JOIN b2b_quotes q ON q.id = s.quote_id`;
type Fila = { id: string; status: EstadoSuscripcion; billing_cycle: 'monthly' | 'annual'; proximo: string | null; quote_number: string };
const mapear = (f: Fila): SuscripcionParaBaja => ({ id: f.id, estado: f.status, ciclo: f.billing_cycle, proximoVencimiento: f.proximo, numeroPresupuesto: Number(f.quote_number) });

export class CancelacionRepositoryPg implements CancelacionRepository {
  constructor(private readonly client: PoolClient) {}

  async suscripcion(institucionId: string): Promise<SuscripcionParaBaja | null> {
    const r = await this.client.query<Fila>(`${SELECT} WHERE s.institution_id = $1 ORDER BY s.created_at DESC LIMIT 1`, [institucionId]);
    return r.rows[0] ? mapear(r.rows[0]) : null;
  }

  async bloquear(suscripcionId: string): Promise<SuscripcionParaBaja> {
    const r = await this.client.query<Fila>(`${SELECT} WHERE s.id = $1 FOR UPDATE OF s`, [suscripcionId]);
    return mapear(r.rows[0]!);
  }

  async ejemplares(suscripcionId: string): Promise<EjemplarARestituir[]> {
    const r = await this.client.query<{ name: string; asset_code: string; condition_status: string }>(
      `SELECT p.name, pc.asset_code, pc.condition_status FROM physical_copies pc JOIN products p ON p.id = pc.product_id
        WHERE pc.current_subscription_id = $1 ORDER BY lower(p.name), pc.asset_code`,
      [suscripcionId],
    );
    return r.rows.map((x) => ({ titulo: x.name, codigo: x.asset_code, condicion: x.condition_status }));
  }

  async prestamosAbiertos(suscripcionId: string): Promise<PrestamoPendiente[]> {
    const r = await this.client.query<{ name: string; asset_code: string; docente: string | null; loaned_at: Date }>(
      `SELECT p.name, pc.asset_code, COALESCE(u.full_name, m.invited_email) AS docente, l.loaned_at
         FROM physical_loans l
         JOIN physical_copies pc ON pc.id = l.physical_copy_id
         JOIN products p ON p.id = pc.product_id
         JOIN institution_members m ON m.id = l.teacher_member_id
         LEFT JOIN users u ON u.id = m.user_id
        WHERE l.subscription_id = $1 AND l.returned_at IS NULL
        ORDER BY l.loaned_at`,
      [suscripcionId],
    );
    return r.rows.map((x) => ({ titulo: x.name, codigo: x.asset_code, docente: x.docente, desde: x.loaned_at }));
  }

  async retiroVigente(suscripcionId: string): Promise<RetiroVigente | null> {
    const r = await this.client.query<{ ticket_number: string; status: string; fecha: string | null; total: number; verificados: number }>(
      `SELECT t.ticket_number, t.status, to_char(t.scheduled_date, 'YYYY-MM-DD') AS fecha,
              (SELECT count(*)::int FROM retrieval_items ri WHERE ri.service_ticket_id = t.id) AS total,
              (SELECT count(*)::int FROM retrieval_items ri WHERE ri.service_ticket_id = t.id AND ri.verified_at IS NOT NULL) AS verificados
         FROM service_tickets t WHERE t.subscription_id = $1 AND t.ticket_type = 'retrieval'
        ORDER BY t.created_at DESC LIMIT 1`,
      [suscripcionId],
    );
    const f = r.rows[0];
    return f ? { numero: Number(f.ticket_number), estado: f.status, fecha: f.fecha, total: f.total, verificados: f.verificados } : null;
  }

  async solicitarBaja(b: { suscripcionId: string; miembroId: string; descripcion: string; fecha: string }) {
    await this.client.query(`UPDATE subscriptions SET status = 'cancellation_requested', cancelled_at = now() WHERE id = $1`, [b.suscripcionId]);
    const t = await this.client.query<{ id: string; ticket_number: string }>(
      `INSERT INTO service_tickets (subscription_id, created_by_member_id, physical_copy_id, ticket_type, status, description, scheduled_date)
       VALUES ($1, $2, NULL, 'retrieval', 'open', $3, $4) RETURNING id, ticket_number`,
      [b.suscripcionId, b.miembroId, b.descripcion, b.fecha],
    );
    const ticket = t.rows[0]!;
    // RN-11: el 100 % de los ejemplares asignados entra al acta, pendiente de verificación.
    const items = await this.client.query(
      `INSERT INTO retrieval_items (service_ticket_id, physical_copy_id)
       SELECT $1, pc.id FROM physical_copies pc WHERE pc.current_subscription_id = $2`,
      [ticket.id, b.suscripcionId],
    );
    // RN-04: pending_retrieval bloquea nuevos préstamos (trigger de préstamos).
    await this.client.query(`UPDATE physical_copies SET location_status = 'pending_retrieval' WHERE current_subscription_id = $1`, [b.suscripcionId]);
    return { ticketId: ticket.id, numero: Number(ticket.ticket_number), ejemplares: items.rowCount ?? 0 };
  }

  async cancelarAlta(suscripcionId: string): Promise<void> {
    await this.client.query(`UPDATE subscriptions SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [suscripcionId]);
  }
}
