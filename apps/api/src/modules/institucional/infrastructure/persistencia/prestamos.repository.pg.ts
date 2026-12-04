import type { PoolClient } from 'pg';
import type {
  DocenteActivo,
  EjemplarParaPrestar,
  EjemplarPrestable,
  FiltroPrestamos,
  PrestamoAbierto,
  PrestamoBloqueado,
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

  async listar(institucionId: string, f: FiltroPrestamos): Promise<PrestamoAbierto[]> {
    // Préstamos de las suscripciones de la institución (RNF-02): abiertos por antigüedad; el
    // historial, los devueltos más recientes primero.
    const r = await this.client.query<{
      id: string;
      physical_copy_id: string;
      asset_code: string;
      name: string;
      docente: string | null;
      teacher_member_id: string;
      course_group: string;
      loaned_at: Date;
      returned_at: Date | null;
      return_condition: 'intact' | 'incomplete' | 'damaged' | null;
      return_notes: string | null;
      sesiones: number;
    }>(
      `SELECT l.id, l.physical_copy_id, pc.asset_code, p.name, COALESCE(u.full_name, m.invited_email) AS docente,
              l.teacher_member_id, l.course_group, l.loaned_at, l.returned_at, l.return_condition, l.return_notes,
              (SELECT count(*)::int FROM game_sessions gs WHERE gs.physical_loan_id = l.id) AS sesiones
         FROM physical_loans l
         JOIN subscriptions s ON s.id = l.subscription_id
         JOIN physical_copies pc ON pc.id = l.physical_copy_id
         JOIN products p ON p.id = pc.product_id
         JOIN institution_members m ON m.id = l.teacher_member_id
         LEFT JOIN users u ON u.id = m.user_id
        WHERE s.institution_id = $1
          AND (CASE WHEN $2::varchar = 'abiertos' THEN l.returned_at IS NULL ELSE l.returned_at IS NOT NULL END)
          AND ($3::uuid IS NULL OR l.teacher_member_id = $3)
          AND ($4::text IS NULL OR p.name ILIKE '%' || $4 || '%' OR pc.asset_code ILIKE '%' || $4 || '%')
        ORDER BY CASE WHEN $2::varchar = 'abiertos' THEN l.loaned_at END ASC, l.returned_at DESC NULLS LAST
        LIMIT 500`,
      [institucionId, f.estado, f.docenteMiembroId, f.q],
    );
    return r.rows.map((x) => ({
      id: x.id,
      ejemplarId: x.physical_copy_id,
      codigo: x.asset_code,
      titulo: x.name,
      docente: x.docente,
      docenteMiembroId: x.teacher_member_id,
      curso: x.course_group,
      desde: x.loaned_at,
      sesiones: x.sesiones,
      devueltoEn: x.returned_at,
      condicionDevolucion: x.return_condition,
      notasDevolucion: x.return_notes,
    }));
  }

  async bloquearPrestamo(id: string): Promise<PrestamoBloqueado | null> {
    const r = await this.client.query<{
      id: string;
      institution_id: string;
      physical_copy_id: string;
      asset_code: string;
      name: string;
      teacher_member_id: string;
      returned_at: Date | null;
    }>(
      `SELECT l.id, s.institution_id, l.physical_copy_id, pc.asset_code, p.name, l.teacher_member_id, l.returned_at
         FROM physical_loans l
         JOIN subscriptions s ON s.id = l.subscription_id
         JOIN physical_copies pc ON pc.id = l.physical_copy_id
         JOIN products p ON p.id = pc.product_id
        WHERE l.id = $1
          FOR UPDATE OF l, pc`,
      [id],
    );
    const f = r.rows[0];
    if (f === undefined) return null;
    const ses = await this.client.query<{ n: number }>(`SELECT count(*)::int AS n FROM game_sessions WHERE physical_loan_id = $1`, [id]);
    return {
      id: f.id,
      institucionId: f.institution_id,
      ejemplarId: f.physical_copy_id,
      codigo: f.asset_code,
      titulo: f.name,
      docenteMiembroId: f.teacher_member_id,
      devueltoEn: f.returned_at,
      sesiones: ses.rows[0]!.n,
    };
  }

  async devolver(d: { prestamoId: string; ejemplarId: string; condicion: 'intact' | 'incomplete' | 'damaged'; notas: string | null }): Promise<void> {
    await this.client.query(
      `UPDATE physical_loans SET returned_at = now(), return_condition = $2, return_notes = $3 WHERE id = $1`,
      [d.prestamoId, d.condicion, d.notas],
    );
    await this.client.query(
      `UPDATE physical_copies SET location_status = 'assigned_to_school', condition_status = $2 WHERE id = $1`,
      [d.ejemplarId, d.condicion],
    );
  }
}
