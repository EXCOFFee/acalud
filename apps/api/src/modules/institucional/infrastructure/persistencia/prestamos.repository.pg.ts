import type { PoolClient } from 'pg';
import type {
  DocenteActivo,
  EjemplarParaPrestar,
  EjemplarPrestable,
  PrestamoAbierto,
  PrestamosRepository,
} from '../../domain/ports/prestamos.repository';

/** Última nota de devolución del ejemplar (CU-24), para el aviso de faltante menor (A2). */
const ULTIMA_NOTA = `(SELECT l.return_notes FROM physical_loans l
                      WHERE l.physical_copy_id = pc.id AND l.return_notes IS NOT NULL
                      ORDER BY l.returned_at DESC NULLS LAST LIMIT 1)`;

export class PrestamosRepositoryPg implements PrestamosRepository {
  constructor(private readonly client: PoolClient) {}

  async prestables(suscripcionId: string): Promise<EjemplarPrestable[]> {
    const r = await this.client.query<{
      id: string;
      asset_code: string;
      product_id: string;
      name: string;
      condition_status: 'intact' | 'incomplete';
      ultima_nota: string | null;
    }>(
      `SELECT pc.id, pc.asset_code, pc.product_id, p.name, pc.condition_status, ${ULTIMA_NOTA} AS ultima_nota
         FROM physical_copies pc JOIN products p ON p.id = pc.product_id
        WHERE pc.current_subscription_id = $1 AND pc.location_status = 'assigned_to_school'
          AND pc.condition_status IN ('intact', 'incomplete')
        ORDER BY lower(p.name), pc.asset_code`,
      [suscripcionId],
    );
    return r.rows.map((f) => ({
      id: f.id,
      codigo: f.asset_code,
      productoId: f.product_id,
      titulo: f.name,
      condicion: f.condition_status,
      ultimaNota: f.ultima_nota,
    }));
  }

  async docentesActivos(institucionId: string): Promise<DocenteActivo[]> {
    const r = await this.client.query<{ id: string; full_name: string | null; email: string; role: 'encargado' | 'docente' }>(
      `SELECT m.id, u.full_name, COALESCE(u.email, m.invited_email) AS email, m.role
         FROM institution_members m LEFT JOIN users u ON u.id = m.user_id
        WHERE m.institution_id = $1 AND m.status = 'active'
        ORDER BY lower(COALESCE(u.full_name, m.invited_email))`,
      [institucionId],
    );
    return r.rows.map((f) => ({ miembroId: f.id, nombre: f.full_name, email: f.email, rol: f.role }));
  }

  async bloquearEjemplar(id: string): Promise<EjemplarParaPrestar | null> {
    const r = await this.client.query<{
      id: string;
      asset_code: string;
      name: string;
      current_subscription_id: string | null;
      location_status: string;
      condition_status: string;
      ultima_nota: string | null;
    }>(
      `SELECT pc.id, pc.asset_code, p.name, pc.current_subscription_id, pc.location_status, pc.condition_status, ${ULTIMA_NOTA} AS ultima_nota
         FROM physical_copies pc JOIN products p ON p.id = pc.product_id
        WHERE pc.id = $1
          FOR UPDATE OF pc`,
      [id],
    );
    const f = r.rows[0];
    return f
      ? {
          id: f.id,
          codigo: f.asset_code,
          titulo: f.name,
          suscripcionId: f.current_subscription_id,
          ubicacion: f.location_status,
          condicion: f.condition_status,
          ultimaNota: f.ultima_nota,
        }
      : null;
  }

  async registrar(p: { suscripcionId: string; ejemplarId: string; docenteMiembroId: string; encargadoMiembroId: string; curso: string }): Promise<string | null> {
    // SAVEPOINT: si la base rechaza (trigger RN-04 o índice de préstamo abierto), se deshace solo
    // este intento y el caso de uso informa A3 sin abortar toda la transacción.
    await this.client.query('SAVEPOINT prestamo');
    try {
      const r = await this.client.query<{ id: string }>(
        `INSERT INTO physical_loans (subscription_id, physical_copy_id, teacher_member_id, handled_by_member_id, course_group)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [p.suscripcionId, p.ejemplarId, p.docenteMiembroId, p.encargadoMiembroId, p.curso],
      );
      await this.client.query(`UPDATE physical_copies SET location_status = 'on_loan' WHERE id = $1`, [p.ejemplarId]);
      await this.client.query('RELEASE SAVEPOINT prestamo');
      return r.rows[0]!.id;
    } catch (e) {
      const codigo = (e as { code?: string }).code;
      if (codigo === '23514' || codigo === '23505') {
        await this.client.query('ROLLBACK TO SAVEPOINT prestamo');
        return null;
      }
      throw e;
    }
  }

  async abiertos(suscripcionId: string): Promise<PrestamoAbierto[]> {
    const r = await this.client.query<{
      id: string;
      physical_copy_id: string;
      asset_code: string;
      name: string;
      docente: string | null;
      teacher_member_id: string;
      course_group: string;
      loaned_at: Date;
    }>(
      `SELECT l.id, l.physical_copy_id, pc.asset_code, p.name, COALESCE(u.full_name, m.invited_email) AS docente,
              l.teacher_member_id, l.course_group, l.loaned_at
         FROM physical_loans l
         JOIN physical_copies pc ON pc.id = l.physical_copy_id
         JOIN products p ON p.id = pc.product_id
         JOIN institution_members m ON m.id = l.teacher_member_id
         LEFT JOIN users u ON u.id = m.user_id
        WHERE l.subscription_id = $1 AND l.returned_at IS NULL
        ORDER BY l.loaned_at`,
      [suscripcionId],
    );
    return r.rows.map((f) => ({
      id: f.id,
      ejemplarId: f.physical_copy_id,
      codigo: f.asset_code,
      titulo: f.name,
      docente: f.docente,
      docenteMiembroId: f.teacher_member_id,
      curso: f.course_group,
      desde: f.loaned_at,
    }));
  }
}
