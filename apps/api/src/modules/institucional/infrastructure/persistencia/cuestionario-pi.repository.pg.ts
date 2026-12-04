import type { PoolClient } from 'pg';
import type { CampoPi, CuestionarioPiRepository, TipoCampoPi, VersionPi } from '../../domain/ports/cuestionario-pi.repository';

export class CuestionarioPiRepositoryPg implements CuestionarioPiRepository {
  constructor(private readonly client: PoolClient) {}

  async versiones(institucionId: string): Promise<VersionPi[]> {
    const r = await this.client.query<{
      id: string;
      version_number: number;
      title: string;
      is_active: boolean;
      created_at: Date;
      autor: string | null;
      sesiones: number;
      campos: number;
    }>(
      `SELECT t.id, t.version_number, t.title, t.is_active, t.created_at,
              COALESCE(u.full_name, m.invited_email) AS autor,
              (SELECT count(*)::int FROM game_sessions gs WHERE gs.template_id = t.id) AS sesiones,
              (SELECT count(*)::int FROM pi_form_fields f WHERE f.template_id = t.id) AS campos
         FROM pi_form_templates t
         JOIN institution_members m ON m.id = t.created_by_member_id
         LEFT JOIN users u ON u.id = m.user_id
        WHERE t.institution_id = $1
        ORDER BY t.version_number DESC`,
      [institucionId],
    );
    return r.rows.map((f) => ({
      id: f.id,
      version: f.version_number,
      titulo: f.title,
      activa: f.is_active,
      creadaEn: f.created_at,
      autor: f.autor,
      sesiones: f.sesiones,
      cantidadCampos: f.campos,
    }));
  }

  async campos(plantillaId: string): Promise<CampoPi[]> {
    const r = await this.client.query<{ field_key: string; label: string; field_type: TipoCampoPi; options_json: string[] | null; is_required: boolean }>(
      `SELECT field_key, label, field_type, options_json, is_required
         FROM pi_form_fields WHERE template_id = $1 ORDER BY display_order, field_key`,
      [plantillaId],
    );
    return r.rows.map((f) => ({ clave: f.field_key, etiqueta: f.label, tipo: f.field_type, opciones: f.options_json, obligatorio: f.is_required }));
  }

  async bloquearYVersionActiva(institucionId: string): Promise<{ id: string; version: number } | null> {
    // La fila de la escuela serializa las publicaciones, incluso la primera (cuando no hay plantillas que bloquear).
    await this.client.query(`SELECT 1 FROM institutions WHERE id = $1 FOR UPDATE`, [institucionId]);
    const r = await this.client.query<{ id: string; version_number: number }>(
      `SELECT id, version_number FROM pi_form_templates WHERE institution_id = $1 AND is_active`,
      [institucionId],
    );
    const f = r.rows[0];
    return f ? { id: f.id, version: f.version_number } : null;
  }

  async publicar(p: { institucionId: string; miembroId: string; titulo: string; campos: CampoPi[] }): Promise<{ id: string; version: number }> {
    await this.client.query(`UPDATE pi_form_templates SET is_active = false WHERE institution_id = $1 AND is_active`, [p.institucionId]);
    const t = await this.client.query<{ id: string; version_number: number }>(
      `INSERT INTO pi_form_templates (institution_id, version_number, title, is_active, created_by_member_id)
       VALUES ($1, (SELECT COALESCE(MAX(version_number), 0) + 1 FROM pi_form_templates WHERE institution_id = $1), $2, true, $3)
       RETURNING id, version_number`,
      [p.institucionId, p.titulo, p.miembroId],
    );
    const plantilla = t.rows[0]!;
    for (const [i, c] of p.campos.entries()) {
      await this.client.query(
        `INSERT INTO pi_form_fields (template_id, field_key, label, field_type, options_json, is_required, display_order)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
        [plantilla.id, c.clave, c.etiqueta, c.tipo, c.opciones === null ? null : JSON.stringify(c.opciones), c.obligatorio, i + 1],
      );
    }
    return { id: plantilla.id, version: plantilla.version_number };
  }
}
