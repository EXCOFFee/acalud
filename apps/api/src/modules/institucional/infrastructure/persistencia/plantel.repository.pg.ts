import type { PoolClient } from 'pg';
import { MiembroYaEnPlantel, YaEsMiembroDeLaInstitucion } from '../../domain/errores';
import type {
  CuentaUsuario,
  EstadoMiembro,
  FiltroPlantel,
  InvitacionRecibida,
  Miembro,
  PlantelRepository,
  RolMiembro,
} from '../../domain/ports/plantel.repository';

const PG_VIOLACION_UNICIDAD = '23505';

interface FilaMiembro {
  id: string;
  institution_id: string;
  user_id: string | null;
  full_name: string | null;
  email: string;
  role: RolMiembro;
  status: EstadoMiembro;
  invited_at: Date;
  joined_at: Date | null;
}

// El correo mostrado es el de la cuenta si existe (puede haber cambiado desde la invitación).
const SELECT_MIEMBRO = `
  SELECT m.id, m.institution_id, m.user_id, u.full_name,
         COALESCE(u.email, m.invited_email) AS email,
         m.role, m.status, m.invited_at, m.joined_at
    FROM institution_members m
    LEFT JOIN users u ON u.id = m.user_id`;

function aMiembro(f: FilaMiembro): Miembro {
  return {
    id: f.id,
    institucionId: f.institution_id,
    usuarioId: f.user_id,
    nombre: f.full_name,
    email: f.email,
    rol: f.role,
    estado: f.status,
    invitadoEn: f.invited_at,
    ingresoEn: f.joined_at,
  };
}

export class PlantelRepositoryPg implements PlantelRepository {
  constructor(private readonly client: PoolClient) {}

  async institucionActiva(institucionId: string): Promise<{ nombre: string } | null> {
    const r = await this.client.query<{ legal_name: string }>(
      `SELECT legal_name FROM institutions WHERE id = $1 AND status = 'active'`,
      [institucionId],
    );
    return r.rows[0] ? { nombre: r.rows[0].legal_name } : null;
  }

  async membresiaDe(institucionId: string, usuarioId: string): Promise<Miembro | null> {
    const r = await this.client.query<FilaMiembro>(
      `${SELECT_MIEMBRO} WHERE m.institution_id = $1 AND m.user_id = $2`,
      [institucionId, usuarioId],
    );
    return r.rows[0] ? aMiembro(r.rows[0]) : null;
  }

  async listar(institucionId: string, filtro: FiltroPlantel): Promise<Miembro[]> {
    const valores: unknown[] = [institucionId];
    let where = 'WHERE m.institution_id = $1';
    if (filtro.estado) {
      valores.push(filtro.estado);
      where += ` AND m.status = $${valores.length}`;
    }
    if (filtro.texto) {
      // Búsqueda literal (sin comodines del usuario): se escapan % y _ antes del ILIKE.
      valores.push(`%${filtro.texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      const p = `$${valores.length}`;
      where += ` AND (u.full_name ILIKE ${p} OR COALESCE(u.email, m.invited_email) ILIKE ${p})`;
    }
    const r = await this.client.query<FilaMiembro>(
      `${SELECT_MIEMBRO} ${where}
        ORDER BY m.role = 'encargado' DESC, m.status = 'active' DESC, lower(COALESCE(u.full_name, m.invited_email))`,
      valores,
    );
    return r.rows.map(aMiembro);
  }

  async buscarMiembro(institucionId: string, miembroId: string, bloquear = false): Promise<Miembro | null> {
    const r = await this.client.query<FilaMiembro>(
      `${SELECT_MIEMBRO} WHERE m.institution_id = $1 AND m.id = $2${bloquear ? ' FOR UPDATE OF m' : ''}`,
      [institucionId, miembroId],
    );
    return r.rows[0] ? aMiembro(r.rows[0]) : null;
  }

  async buscarPendientePorEmail(institucionId: string, email: string): Promise<Miembro | null> {
    const r = await this.client.query<FilaMiembro>(
      `${SELECT_MIEMBRO}
        WHERE m.institution_id = $1 AND m.user_id IS NULL AND m.status = 'invited'
          AND lower(m.invited_email) = lower($2)`,
      [institucionId, email],
    );
    return r.rows[0] ? aMiembro(r.rows[0]) : null;
  }

  async buscarCuentaPorEmail(email: string): Promise<CuentaUsuario | null> {
    // users.email es único sin distinguir mayúsculas (constraints.integration.spec).
    const r = await this.client.query<{ id: string; email: string; full_name: string }>(
      `SELECT id, email, full_name FROM users WHERE lower(email) = lower($1)`,
      [email],
    );
    const f = r.rows[0];
    return f ? { id: f.id, email: f.email, nombre: f.full_name } : null;
  }

  async crearInvitacion(datos: {
    institucionId: string;
    usuarioId: string | null;
    email: string;
    rol: RolMiembro;
  }): Promise<string> {
    try {
      const r = await this.client.query<{ id: string }>(
        `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, invited_at)
         VALUES ($1, $2, $3, $4, 'invited', now())
         RETURNING id`,
        [datos.institucionId, datos.usuarioId, datos.email, datos.rol],
      );
      return r.rows[0]!.id;
    } catch (e) {
      // Carrera entre dos invitaciones simultáneas: la unicidad de la base decide (RN-21.1).
      if ((e as { code?: string }).code === PG_VIOLACION_UNICIDAD) throw new MiembroYaEnPlantel('invited');
      throw e;
    }
  }

  async renovarInvitacion(miembroId: string): Promise<void> {
    await this.client.query(`UPDATE institution_members SET invited_at = now() WHERE id = $1`, [miembroId]);
  }

  async contarPrestamosAbiertos(miembroId: string): Promise<number> {
    const r = await this.client.query<{ n: string }>(
      `SELECT count(*) AS n FROM physical_loans WHERE teacher_member_id = $1 AND returned_at IS NULL`,
      [miembroId],
    );
    return Number(r.rows[0]!.n);
  }

  async bloquearEncargadosActivos(institucionId: string): Promise<string[]> {
    const r = await this.client.query<{ id: string }>(
      `SELECT id FROM institution_members
        WHERE institution_id = $1 AND role = 'encargado' AND status = 'active'
        ORDER BY id
        FOR UPDATE`,
      [institucionId],
    );
    return r.rows.map((f) => f.id);
  }

  async revocar(miembroId: string): Promise<void> {
    await this.client.query(
      `UPDATE institution_members SET status = 'revoked', revoked_at = now() WHERE id = $1`,
      [miembroId],
    );
  }

  async cambiarRol(miembroId: string, rol: RolMiembro): Promise<void> {
    await this.client.query(`UPDATE institution_members SET role = $2 WHERE id = $1`, [miembroId, rol]);
  }

  async rehabilitar(miembroId: string, rol: RolMiembro): Promise<void> {
    try {
      await this.client.query(
        `UPDATE institution_members
            SET status = 'invited', role = $2, invited_at = now(), joined_at = NULL, revoked_at = NULL
          WHERE id = $1`,
        [miembroId, rol],
      );
    } catch (e) {
      // Mientras estaba revocado se pudo haber invitado de nuevo ese correo: ya hay una vigente.
      if ((e as { code?: string }).code === PG_VIOLACION_UNICIDAD) throw new MiembroYaEnPlantel('invited');
      throw e;
    }
  }

  // ── Lado del docente invitado (CU-21 A3) ──

  /** Condición "esta invitación es del usuario": por cuenta, o por correo verificado (V8). */
  private static readonly ES_DEL_USUARIO = `
    m.status = 'invited' AND i.status = 'active'
    AND (m.user_id = $1
         OR ($3::boolean AND m.user_id IS NULL AND lower(m.invited_email) = lower($2)))`;

  async listarInvitacionesDe(usuarioId: string, email: string, incluirPorEmail: boolean): Promise<InvitacionRecibida[]> {
    const r = await this.client.query<FilaInvitacion>(
      `SELECT m.id, m.institution_id, i.legal_name, m.role, m.invited_at
         FROM institution_members m JOIN institutions i ON i.id = m.institution_id
        WHERE ${PlantelRepositoryPg.ES_DEL_USUARIO}
        ORDER BY m.invited_at DESC`,
      [usuarioId, email, incluirPorEmail],
    );
    return r.rows.map(aInvitacion);
  }

  async buscarInvitacionDe(
    miembroId: string,
    usuarioId: string,
    email: string,
    incluirPorEmail: boolean,
  ): Promise<InvitacionRecibida | null> {
    const r = await this.client.query<FilaInvitacion>(
      `SELECT m.id, m.institution_id, i.legal_name, m.role, m.invited_at
         FROM institution_members m JOIN institutions i ON i.id = m.institution_id
        WHERE ${PlantelRepositoryPg.ES_DEL_USUARIO} AND m.id = $4
        FOR UPDATE OF m`,
      [usuarioId, email, incluirPorEmail, miembroId],
    );
    return r.rows[0] ? aInvitacion(r.rows[0]) : null;
  }

  async aceptar(miembroId: string, usuarioId: string): Promise<void> {
    await this.reclamar(
      `UPDATE institution_members SET status = 'active', joined_at = now(), user_id = $2 WHERE id = $1`,
      miembroId,
      usuarioId,
    );
  }

  async rechazar(miembroId: string, usuarioId: string): Promise<void> {
    await this.reclamar(
      `UPDATE institution_members SET status = 'revoked', revoked_at = now(), user_id = $2 WHERE id = $1`,
      miembroId,
      usuarioId,
    );
  }

  async usuariosEncargadosActivos(institucionId: string): Promise<string[]> {
    const r = await this.client.query<{ user_id: string }>(
      `SELECT user_id FROM institution_members
        WHERE institution_id = $1 AND role = 'encargado' AND status = 'active' AND user_id IS NOT NULL`,
      [institucionId],
    );
    return r.rows.map((f) => f.user_id);
  }

  /** Al reclamar una invitación por correo (V8) puede chocar con otra membresía del usuario (RN-21.1). */
  private async reclamar(sql: string, miembroId: string, usuarioId: string): Promise<void> {
    try {
      await this.client.query(sql, [miembroId, usuarioId]);
    } catch (e) {
      if ((e as { code?: string }).code === PG_VIOLACION_UNICIDAD) throw new YaEsMiembroDeLaInstitucion();
      throw e;
    }
  }
}

interface FilaInvitacion {
  id: string;
  institution_id: string;
  legal_name: string;
  role: RolMiembro;
  invited_at: Date;
}

function aInvitacion(f: FilaInvitacion): InvitacionRecibida {
  return {
    miembroId: f.id,
    institucionId: f.institution_id,
    institucionNombre: f.legal_name,
    rol: f.role,
    invitadoEn: f.invited_at,
  };
}
