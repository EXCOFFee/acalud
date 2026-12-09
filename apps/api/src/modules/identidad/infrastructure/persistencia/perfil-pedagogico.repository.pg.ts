import type { Pool, PoolClient } from 'pg';
import type {
  InstitucionVinculada,
  OpcionCatalogo,
  PerfilPedagogico,
  PerfilPedagogicoRepository,
} from '../../domain/ports/perfil-pedagogico.repository';
import type { DatosPerfilPedagogico } from '../../domain/perfil-pedagogico';

type Ejecutor = Pool | PoolClient;

/** Perfil pedagógico (CU-05): `users.full_name`, `teacher_profiles` y sus tablas puente de niveles y materias. */
export class PerfilPedagogicoRepositoryPg implements PerfilPedagogicoRepository {
  constructor(private readonly db: Ejecutor) {}

  async perfil(cuentaId: string): Promise<PerfilPedagogico | null> {
    const u = await this.db.query<{ full_name: string; email: string; email_verified: boolean; notify_offers: boolean | null }>(
      `SELECT u.full_name, u.email, u.email_verified, tp.notify_offers
         FROM users u LEFT JOIN teacher_profiles tp ON tp.user_id = u.id
        WHERE u.id = $1`,
      [cuentaId],
    );
    const fila = u.rows[0];
    if (fila === undefined) return null;
    // V108: en serie. `db` puede ser una sola conexión (la unidad de trabajo le pasa su PoolClient) y ahí
    // un Promise.all superpone consultas en la misma conexión: pg@9 lo rechaza.
    const niveles = await this.db.query<{ id: string }>(`SELECT level_id AS id FROM teacher_profile_levels WHERE teacher_user_id = $1`, [cuentaId]);
    const materias = await this.db.query<{ id: string }>(`SELECT subject_id AS id FROM teacher_profile_subjects WHERE teacher_user_id = $1`, [cuentaId]);
    return {
      nombreCompleto: fila.full_name,
      email: fila.email,
      emailVerificado: fila.email_verified,
      niveles: niveles.rows.map((x) => x.id),
      materias: materias.rows.map((x) => x.id),
      notifyOffers: fila.notify_offers ?? false, // A2: sin fila previa, FALSE
    };
  }

  async catalogo(): Promise<{ niveles: OpcionCatalogo[]; materias: OpcionCatalogo[] }> {
    const niveles = await this.db.query<OpcionCatalogo>(`SELECT id, name AS nombre FROM levels ORDER BY display_order NULLS LAST, name`);
    const materias = await this.db.query<OpcionCatalogo>(`SELECT id, name AS nombre FROM subjects ORDER BY name`);
    return { niveles: niveles.rows, materias: materias.rows };
  }

  /** Misma regla que la bandeja de invitaciones (CU-21 A3): por cuenta, o por correo si está verificado. */
  async instituciones(cuentaId: string): Promise<InstitucionVinculada[]> {
    const r = await this.db.query<InstitucionVinculada>(
      `SELECT i.id, i.legal_name AS nombre, m.role AS rol, m.status::text AS estado
         FROM institution_members m
         JOIN institutions i ON i.id = m.institution_id
         JOIN users u ON u.id = $1
        WHERE m.status IN ('active', 'invited') AND i.status = 'active'
          AND (m.user_id = u.id OR (u.email_verified AND m.user_id IS NULL AND lower(m.invited_email) = lower(u.email)))
        ORDER BY lower(i.legal_name)`,
      [cuentaId],
    );
    return r.rows;
  }

  async inexistentes(tipo: 'niveles' | 'materias', ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const tabla = tipo === 'niveles' ? 'levels' : 'subjects'; // nombres fijos, nunca del usuario
    const r = await this.db.query<{ id: string }>(`SELECT id FROM ${tabla} WHERE id = ANY($1::uuid[])`, [ids]);
    const existentes = new Set(r.rows.map((x) => x.id));
    return ids.filter((id) => !existentes.has(id));
  }

  async guardar(cuentaId: string, d: DatosPerfilPedagogico): Promise<void> {
    await this.db.query(`UPDATE users SET full_name = $2 WHERE id = $1`, [cuentaId, d.nombreCompleto]);
    await this.db.query(
      `INSERT INTO teacher_profiles (user_id, notify_offers) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET notify_offers = EXCLUDED.notify_offers`,
      [cuentaId, d.notifyOffers],
    );
    await this.db.query(`DELETE FROM teacher_profile_levels WHERE teacher_user_id = $1 AND NOT (level_id = ANY($2::uuid[]))`, [cuentaId, d.niveles]);
    await this.db.query(
      `INSERT INTO teacher_profile_levels (teacher_user_id, level_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
      [cuentaId, d.niveles],
    );
    await this.db.query(`DELETE FROM teacher_profile_subjects WHERE teacher_user_id = $1 AND NOT (subject_id = ANY($2::uuid[]))`, [cuentaId, d.materias]);
    await this.db.query(
      `INSERT INTO teacher_profile_subjects (teacher_user_id, subject_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
      [cuentaId, d.materias],
    );
  }
}
