import type { PoolClient } from 'pg';
import type {
  AdminRecuperosRepository,
  CondicionRecibida,
  DetalleRecupero,
  FilaRecupero,
  ItemActa,
} from '../../domain/ports/admin-recuperos.repository';
import type { EstadoTicket } from '../../domain/ports/admin-tickets.repository';
import type { EstadoSuscripcion } from '../../domain/ports/suscripcion.repository';

const FECHA = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;

interface FilaPg {
  id: string;
  subscription_id: string;
  legal_name: string;
  status: EstadoTicket;
  sub_status: EstadoSuscripcion;
  scheduled_date: string | null;
  verificados: number;
  total_items: number;
}

const COLUMNAS = `t.id, t.subscription_id, i.legal_name, t.status, s.status AS sub_status, ${FECHA('t.scheduled_date')} AS scheduled_date,
       (SELECT count(*)::int FROM retrieval_items ri WHERE ri.service_ticket_id = t.id AND ri.verified_at IS NOT NULL) AS verificados,
       (SELECT count(*)::int FROM retrieval_items ri WHERE ri.service_ticket_id = t.id) AS total_items`;
const DESDE = `FROM service_tickets t JOIN subscriptions s ON s.id = t.subscription_id JOIN institutions i ON i.id = s.institution_id`;

const aFila = (f: FilaPg): FilaRecupero => ({
  ticketId: f.id,
  suscripcionId: f.subscription_id,
  institucion: f.legal_name,
  estadoTicket: f.status,
  estadoSuscripcion: f.sub_status,
  fechaRetiro: f.scheduled_date,
  verificados: f.verificados,
  total: f.total_items,
});

export class AdminRecuperosRepositoryPg implements AdminRecuperosRepository {
  constructor(private readonly client: PoolClient) {}

  async listar(f: { estado: EstadoTicket | null; pagina: number; tamanio: number }): Promise<{ filas: FilaRecupero[]; total: number }> {
    const r = await this.client.query<FilaPg & { total: string }>(
      `SELECT ${COLUMNAS}, count(*) OVER () AS total ${DESDE}
        WHERE t.ticket_type = 'retrieval' AND ($1::varchar IS NULL OR t.status = $1)
        ORDER BY (t.status = 'closed'), t.scheduled_date NULLS FIRST, t.created_at
        LIMIT $2 OFFSET $3`,
      [f.estado, f.tamanio, (f.pagina - 1) * f.tamanio],
    );
    return { total: Number(r.rows[0]?.total ?? 0), filas: r.rows.map(aFila) };
  }

  async detalle(ticketId: string): Promise<DetalleRecupero | null> {
    const r = await this.client.query<FilaPg & { quote_number: string; vinculados: number }>(
      `SELECT ${COLUMNAS}, q.quote_number,
              (SELECT count(*)::int FROM physical_copies pc WHERE pc.current_subscription_id = t.subscription_id) AS vinculados
         ${DESDE} JOIN b2b_quotes q ON q.id = s.quote_id
        WHERE t.id = $1 AND t.ticket_type = 'retrieval'`,
      [ticketId],
    );
    const f = r.rows[0];
    if (f === undefined) return null;
    const items = await this.client.query<{
      id: string;
      physical_copy_id: string;
      asset_code: string;
      name: string;
      received_condition: CondicionRecibida | null;
      replacement_charge_amount: string;
      notes: string | null;
      verified_at: Date | null;
    }>(
      `SELECT ri.id, ri.physical_copy_id, pc.asset_code, p.name, ri.received_condition, ri.replacement_charge_amount, ri.notes, ri.verified_at
         FROM retrieval_items ri JOIN physical_copies pc ON pc.id = ri.physical_copy_id JOIN products p ON p.id = pc.product_id
        WHERE ri.service_ticket_id = $1
        ORDER BY pc.asset_code`,
      [ticketId],
    );
    return {
      ...aFila(f),
      numeroPresupuesto: Number(f.quote_number),
      ejemplaresVinculados: f.vinculados,
      items: items.rows.map(
        (x): ItemActa => ({
          id: x.id,
          ejemplarId: x.physical_copy_id,
          codigo: x.asset_code,
          titulo: x.name,
          condicionRecibida: x.received_condition,
          cargo: Number(x.replacement_charge_amount),
          notas: x.notes,
          verificadoEn: x.verified_at,
        }),
      ),
    };
  }

  async coordinar(ticketId: string, suscripcionId: string, fecha: string): Promise<void> {
    await this.client.query(`UPDATE service_tickets SET status = 'in_progress', scheduled_date = $2::date WHERE id = $1`, [ticketId, fecha]);
    await this.client.query(`UPDATE subscriptions SET status = 'retrieving' WHERE id = $1`, [suscripcionId]);
  }

  async bloquearItem(ticketId: string, itemId: string): Promise<{ id: string; ejemplarId: string; verificado: boolean } | null> {
    const r = await this.client.query<{ id: string; physical_copy_id: string; verified_at: Date | null }>(
      `SELECT id, physical_copy_id, verified_at FROM retrieval_items WHERE id = $1 AND service_ticket_id = $2 FOR UPDATE`,
      [itemId, ticketId],
    );
    const f = r.rows[0];
    return f ? { id: f.id, ejemplarId: f.physical_copy_id, verificado: f.verified_at !== null } : null;
  }

  async verificarItem(itemId: string, d: { condicion: CondicionRecibida; cargo: number; notas: string | null }): Promise<void> {
    await this.client.query(
      `UPDATE retrieval_items SET received_condition = $2, replacement_charge_amount = $3, notes = $4, verified_at = now() WHERE id = $1`,
      [itemId, d.condicion, d.cargo, d.notas],
    );
  }

  async liberarEjemplar(ejemplarId: string, condicion: CondicionRecibida): Promise<void> {
    // intact → depósito intacto; incomplete/damaged → mantenimiento con esa condición;
    // missing → baja patrimonial (V4: lost + retired, ck_copy_baja_retirada).
    await this.client.query(
      `UPDATE physical_copies
          SET current_subscription_id = NULL,
              location_status = CASE $2::varchar WHEN 'intact' THEN 'warehouse' WHEN 'missing' THEN 'lost' ELSE 'in_maintenance' END,
              condition_status = CASE $2::varchar WHEN 'missing' THEN 'retired' ELSE $2::varchar END
        WHERE id = $1`,
      [ejemplarId, condicion],
    );
  }

  async pendientes(ticketId: string, suscripcionId: string): Promise<{ items: number; ejemplares: number }> {
    const r = await this.client.query<{ items: number; ejemplares: number }>(
      `SELECT (SELECT count(*)::int FROM retrieval_items WHERE service_ticket_id = $1 AND verified_at IS NULL) AS items,
              (SELECT count(*)::int FROM physical_copies WHERE current_subscription_id = $2) AS ejemplares`,
      [ticketId, suscripcionId],
    );
    return r.rows[0]!;
  }

  async cerrar(ticketId: string, suscripcionId: string): Promise<void> {
    await this.client.query(`UPDATE service_tickets SET status = 'closed' WHERE id = $1`, [ticketId]);
    await this.client.query(`UPDATE subscriptions SET status = 'closed' WHERE id = $1`, [suscripcionId]);
  }
}
