import { createHash, randomUUID } from 'node:crypto';
import type { CtxApp } from './app';

/**
 * Transición CU-26 (decisión del usuario, 2026-12-04): la carga v1 (POST /docentes/me/sesiones-juego)
 * se retiró, pero el historial, los reportes y el dashboard v1 (CU-27/28/29, todavía sin reescribir)
 * siguen leyendo sus columnas. Este helper siembra por SQL una sesión con la forma de v2 (préstamo,
 * suscripción y plantilla obligatorios) más los datos de v1 que esos tests verifican.
 * Se elimina al reescribir CU-27/28/29.
 */
export async function sembrarSesionLegada(
  ctx: CtxApp,
  token: string,
  b: {
    producto_id: string;
    fecha_uso: string;
    grupo: string;
    cantidad_estudiantes: number;
    duracion_minutos: number;
    satisfaccion_docente: number;
    aprendizajes_clave: string;
    dificultades?: string | null;
    reutilizaria: boolean;
  },
): Promise<{ status: number; body: { sessionId: string } }> {
  const q = <T extends Record<string, unknown>>(sql: string, p: unknown[]) => ctx.pg.query<T>(sql, p).then((r) => r.rows);
  const hash = createHash('sha256').update(token).digest('hex');
  const [m] = await q<{ id: string; institution_id: string }>(
    `SELECT m.id, m.institution_id FROM sessions s JOIN institution_members m ON m.user_id = s.user_id AND m.status = 'active'
      WHERE s.token_hash = $1 ORDER BY m.joined_at LIMIT 1`,
    [hash],
  );
  if (m === undefined) throw new Error('sembrarSesionLegada: el token no es de un miembro activo');
  const inst = m.institution_id;

  let [sus] = await q<{ id: string }>(`SELECT id FROM subscriptions WHERE institution_id = $1 AND status = 'active' LIMIT 1`, [inst]);
  if (sus === undefined) {
    const [cot] = await q<{ id: string }>(
      `INSERT INTO b2b_quotes (institution_id, requested_by_member_id, billing_cycle) VALUES ($1, $2, 'monthly') RETURNING id`,
      [inst, m.id],
    );
    [sus] = await q<{ id: string }>(
      `INSERT INTO subscriptions (institution_id, quote_id, billing_cycle, agreed_price, status) VALUES ($1, $2, 'monthly', 0, 'active') RETURNING id`,
      [inst, cot!.id],
    );
  }
  let [tpl] = await q<{ id: string }>(`SELECT id FROM pi_form_templates WHERE institution_id = $1 AND is_active`, [inst]);
  if (tpl === undefined) {
    [tpl] = await q<{ id: string }>(
      `INSERT INTO pi_form_templates (institution_id, version_number, title, is_active, created_by_member_id)
       VALUES ($1, 1, 'Seguimiento Estándar Acalud', true, $2) RETURNING id`,
      [inst, m.id],
    );
  }
  const [copia] = await q<{ id: string }>(
    `INSERT INTO physical_copies (product_id, asset_code, location_status, current_subscription_id)
     VALUES ($1, $2, 'assigned_to_school', $3) RETURNING id`,
    [b.producto_id, `LEG-${randomUUID().slice(0, 12)}`, sus!.id],
  );
  const [prestamo] = await q<{ id: string }>(
    `INSERT INTO physical_loans (subscription_id, physical_copy_id, teacher_member_id, handled_by_member_id, course_group, loaned_at)
     VALUES ($1, $2, $3, $3, $4, now() - interval '400 days') RETURNING id`,
    [sus!.id, copia!.id, m.id, b.grupo],
  );
  const fecha = b.fecha_uso.length === 10 ? b.fecha_uso : new Date(b.fecha_uso).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
  const [s] = await q<{ id: string }>(
    `INSERT INTO game_sessions (subscription_id, physical_loan_id, product_id, teacher_member_id, template_id, session_date, course_group,
                                student_count, duration_minutes, general_satisfaction, key_learnings, difficulties, would_reuse)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [sus!.id, prestamo!.id, b.producto_id, m.id, tpl!.id, fecha, b.grupo, b.cantidad_estudiantes, b.duracion_minutos, b.satisfaccion_docente, b.aprendizajes_clave, b.dificultades ?? null, b.reutilizaria],
  );
  return { status: 201, body: { sessionId: s!.id } };
}
