import type { PoolClient } from 'pg';
import type {
  AdminTicketsRepository,
  DetalleTicket,
  EstadoTicket,
  FiltroTickets,
  FilaTicket,
  TicketBloqueado,
  TipoTicket,
} from '../../domain/ports/admin-tickets.repository';

const FECHA = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;

interface FilaPg {
  id: string;
  ticket_type: TipoTicket;
  status: EstadoTicket;
  legal_name: string;
  subscription_id: string;
  asset_code: string | null;
  titulo: string | null;
  description: string;
  scheduled_date: string | null;
  is_over_quota: boolean;
  created_at: Date;
}

const COLUMNAS = `t.id, t.ticket_type, t.status, i.legal_name, t.subscription_id, pc.asset_code, p.name AS titulo,
       t.description, ${FECHA('t.scheduled_date')} AS scheduled_date, t.is_over_quota, t.created_at`;
const DESDE = `FROM service_tickets t
  JOIN subscriptions s ON s.id = t.subscription_id
  JOIN institutions i ON i.id = s.institution_id
  LEFT JOIN physical_copies pc ON pc.id = t.physical_copy_id
  LEFT JOIN products p ON p.id = pc.product_id`;

const aFila = (f: FilaPg): FilaTicket => ({
  id: f.id,
  tipo: f.ticket_type,
  estado: f.status,
  institucion: f.legal_name,
  suscripcionId: f.subscription_id,
  codigoEjemplar: f.asset_code,
  tituloEjemplar: f.titulo,
  descripcion: f.description,
  fechaAgendada: f.scheduled_date,
  fueraDeCupo: f.is_over_quota,
  creadoEn: f.created_at,
});

export class AdminTicketsRepositoryPg implements AdminTicketsRepository {
  constructor(private readonly client: PoolClient) {}

  async listar(f: FiltroTickets): Promise<{ filas: FilaTicket[]; total: number }> {
    // RNF-01: abiertos primero, después agendados, en curso y por fecha.
    const r = await this.client.query<FilaPg & { total: string }>(
      `SELECT ${COLUMNAS}, count(*) OVER () AS total ${DESDE}
        WHERE ($1::varchar IS NULL OR t.ticket_type = $1)
          AND ($2::varchar IS NULL OR t.status = $2)
          AND ($3::boolean OR t.ticket_type <> 'retrieval')
        ORDER BY array_position(ARRAY['open', 'scheduled', 'in_progress', 'resolved', 'closed']::varchar[], t.status),
                 t.scheduled_date NULLS LAST, t.created_at
        LIMIT $4 OFFSET $5`,
      [f.tipo, f.estado, f.incluirRecupero, f.tamanio, (f.pagina - 1) * f.tamanio],
    );
    return { total: Number(r.rows[0]?.total ?? 0), filas: r.rows.map(aFila) };
  }

  async detalle(id: string): Promise<DetalleTicket | null> {
    const r = await this.client.query<
      FilaPg & {
        resolution_notes: string | null;
        copia_id: string | null;
        product_id: string | null;
        location_status: string | null;
        condition_status: string | null;
        copia_suscripcion: string | null;
      }
    >(
      `SELECT ${COLUMNAS}, t.resolution_notes, pc.id AS copia_id, pc.product_id, pc.location_status, pc.condition_status,
              pc.current_subscription_id AS copia_suscripcion
         ${DESDE}
        WHERE t.id = $1`,
      [id],
    );
    const f = r.rows[0];
    if (f === undefined) return null;
    const reemplazos =
      f.product_id === null
        ? []
        : (
            await this.client.query<{ id: string; asset_code: string }>(
              `SELECT id, asset_code FROM physical_copies
                WHERE product_id = $1 AND location_status = 'warehouse' AND condition_status = 'intact' AND current_subscription_id IS NULL
                ORDER BY acquired_at, asset_code`,
              [f.product_id],
            )
          ).rows.map((x) => ({ id: x.id, codigo: x.asset_code }));
    return {
      ...aFila(f),
      notasResolucion: f.resolution_notes,
      ejemplar:
        f.copia_id === null
          ? null
          : {
              id: f.copia_id,
              codigo: f.asset_code!,
              productoId: f.product_id!,
              titulo: f.titulo!,
              ubicacion: f.location_status!,
              condicion: f.condition_status!,
              suscripcionId: f.copia_suscripcion,
            },
      reemplazosDisponibles: reemplazos,
    };
  }

  async bloquear(id: string): Promise<TicketBloqueado | null> {
    const r = await this.client.query<{
      id: string;
      ticket_type: TipoTicket;
      status: EstadoTicket;
      subscription_id: string;
      physical_copy_id: string | null;
      legal_name: string;
    }>(
      `SELECT t.id, t.ticket_type, t.status, t.subscription_id, t.physical_copy_id, i.legal_name
         FROM service_tickets t JOIN subscriptions s ON s.id = t.subscription_id JOIN institutions i ON i.id = s.institution_id
        WHERE t.id = $1
          FOR UPDATE OF t`,
      [id],
    );
    const f = r.rows[0];
    return f
      ? { id: f.id, tipo: f.ticket_type, estado: f.status, suscripcionId: f.subscription_id, ejemplarId: f.physical_copy_id, institucion: f.legal_name }
      : null;
  }

  async agendar(id: string, fecha: string): Promise<void> {
    await this.client.query(`UPDATE service_tickets SET status = 'scheduled', scheduled_date = $2::date WHERE id = $1`, [id, fecha]);
  }

  async cambiarEstado(id: string, estado: EstadoTicket): Promise<void> {
    await this.client.query(`UPDATE service_tickets SET status = $2 WHERE id = $1`, [id, estado]);
  }

  async resolver(id: string, estado: 'resolved' | 'closed', notas: string): Promise<void> {
    await this.client.query(`UPDATE service_tickets SET status = $2, resolution_notes = $3 WHERE id = $1`, [id, estado, notas]);
  }

  async retirarAMantenimiento(ejemplarId: string): Promise<void> {
    await this.client.query(
      `UPDATE physical_copies SET current_subscription_id = NULL, location_status = 'in_maintenance' WHERE id = $1`,
      [ejemplarId],
    );
  }

  async reingresarReparado(ejemplarId: string, suscripcionId: string): Promise<void> {
    await this.client.query(
      `UPDATE physical_copies SET current_subscription_id = $2, location_status = 'assigned_to_school', condition_status = 'intact' WHERE id = $1`,
      [ejemplarId, suscripcionId],
    );
  }
}
