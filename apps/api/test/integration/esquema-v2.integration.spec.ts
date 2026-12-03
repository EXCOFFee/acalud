import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from 'pg';
import { levantarPostgresConEsquema, primeraFila, type CtxPostgres } from './helpers/postgres';

/**
 * Fase 2 de la migración a v2 (migraciones 0022+, estrategia "expandir ahora, renombrar con
 * cada CU"). Un bloque por migración, contra PostgreSQL REAL (Testcontainers): se prueban las
 * reglas que la base hace cumplir por sí sola (CHECK, UNIQUE, triggers), no el código.
 */
let ctx: CtxPostgres;
let db: Client;

beforeAll(async () => {
  ctx = await levantarPostgresConEsquema();
  db = ctx.client;
});

afterAll(async () => {
  await ctx?.detener();
});

/** Ejecuta y devuelve el SQLSTATE del error (o undefined si no falló). */
async function codigoDeError(sql: string, params: unknown[] = []): Promise<string | undefined> {
  try {
    await db.query('SAVEPOINT intento');
    await db.query(sql, params);
    await db.query('RELEASE SAVEPOINT intento');
    return undefined;
  } catch (e) {
    await db.query('ROLLBACK TO SAVEPOINT intento');
    return (e as { code?: string }).code;
  }
}

const UNIQUE_VIOLADO = '23505';

// Cada test corre dentro de una transacción que se descarta: no se contaminan entre sí.
async function enTransaccion(fn: () => Promise<void>): Promise<void> {
  await db.query('BEGIN');
  try {
    await fn();
  } finally {
    await db.query('ROLLBACK');
  }
}

// ── Invariantes de todas las tablas (se re-verifican con cada migración nueva) ──
describe('Invariantes de seguridad y rendimiento del esquema', () => {
  it('toda tabla de negocio tiene RLS activado (0003: deny-all)', async () => {
    const r = await db.query<{ tabla: string }>(
      `SELECT c.relname AS tabla
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
          AND c.relname <> 'schema_migrations' AND NOT c.relrowsecurity`,
    );
    expect(r.rows.map((f) => f.tabla)).toEqual([]);
  });

  it('acalud_app puede leer y escribir toda tabla de negocio (DEFAULT PRIVILEGES de 0020)', async () => {
    const r = await db.query<{ tabla: string }>(
      // Se pasa el oid (no un nombre armado): el planner puede evaluar la función sobre tablas
      // de catálogo antes de filtrar por esquema, y con un nombre "public.x" fallaría.
      `SELECT c.relname AS tabla
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'schema_migrations'
          AND NOT (has_table_privilege('acalud_app', c.oid, 'SELECT')
               AND has_table_privilege('acalud_app', c.oid, 'INSERT'))`,
    );
    expect(r.rows.map((f) => f.tabla)).toEqual([]);
  });

  it('toda clave foránea de las tablas v2 tiene un índice que la cubre', async () => {
    // Postgres no indexa las FK solo; sin índice, los JOIN y los ON DELETE recorren la tabla
    // entera (skill supabase-postgres-best-practices: schema-foreign-key-indexes).
    // Se controla solo lo creado desde 0022: las tablas v1 se revisan al renombrarlas.
    const r = await db.query<{ tabla: string; columna: string }>(
      `SELECT c.conrelid::regclass::text AS tabla, a.attname AS columna
         FROM pg_constraint c
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f'
          AND c.conrelid::regclass::text = ANY($1::text[])
          AND NOT EXISTS (
            SELECT 1 FROM pg_index i
             WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1])`,
      [TABLAS_V2],
    );
    expect(r.rows).toEqual([]);
  });
});

/** Tablas creadas por las migraciones v2 (se agrega cada tabla nueva acá). */
const TABLAS_V2: string[] = [
  'soft_skills',
  'product_levels',
  'product_subjects',
  'product_soft_skills',
  'teacher_profile_levels',
  'teacher_profile_subjects',
];

const FK_VIOLADA = '23503';

async function crearJuego(): Promise<string> {
  const r = await db.query<{ id: string }>(
    `INSERT INTO products (name, price, weight_grams, stock, is_active)
     VALUES ('Juego v2', 1000, 500, 5, true) RETURNING id`,
  );
  return primeraFila(r).id;
}

async function idNivel(nombre: string): Promise<string> {
  return primeraFila(await db.query<{ id: string }>(`SELECT id FROM levels WHERE name = $1`, [nombre])).id;
}

// ── 0022 ─────────────────────────────────────────────────────────────────────
describe('0022 · niveles B2B y habilidades blandas (RN-08, CU-05, CU-07, CU-30)', () => {
  it('Inicial, Primaria y Secundaria quedan habilitados para B2B; Superior / Adultos no', async () => {
    const r = await db.query<{ name: string; allowed_in_b2b: boolean; display_order: number }>(
      `SELECT name, allowed_in_b2b, display_order FROM levels ORDER BY display_order`,
    );
    expect(r.rows).toEqual([
      { name: 'Inicial', allowed_in_b2b: true, display_order: 1 },
      { name: 'Primaria', allowed_in_b2b: true, display_order: 2 },
      { name: 'Secundaria', allowed_in_b2b: true, display_order: 3 },
      { name: 'Superior / Adultos', allowed_in_b2b: false, display_order: 4 },
    ]);
  });

  it('soft_skills no admite nombres repetidos', async () => {
    await enTransaccion(async () => {
      await db.query(`INSERT INTO soft_skills (name) VALUES ('Trabajo en equipo')`);
      expect(await codigoDeError(`INSERT INTO soft_skills (name) VALUES ('Trabajo en equipo')`)).toBe(
        UNIQUE_VIOLADO,
      );
    });
  });

  it('soft_skills genera el id solo', async () => {
    await enTransaccion(async () => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO soft_skills (name, description) VALUES ('Empatía', 'Ponerse en el lugar del otro') RETURNING id`,
      );
      expect(primeraFila(r).id).toMatch(/^[0-9a-f-]{36}$/);
    });
  });
});

// ── 0023 ─────────────────────────────────────────────────────────────────────
describe('0023 · etiquetas pedagógicas y perfil docente múltiple (CU-05, CU-07, CU-30)', () => {
  it('un juego no repite el mismo nivel (PK compuesta)', async () => {
    await enTransaccion(async () => {
      const juego = await crearJuego();
      const nivel = await idNivel('Primaria');
      await db.query(`INSERT INTO product_levels (product_id, level_id) VALUES ($1, $2)`, [juego, nivel]);
      expect(
        await codigoDeError(`INSERT INTO product_levels (product_id, level_id) VALUES ($1, $2)`, [juego, nivel]),
      ).toBe(UNIQUE_VIOLADO);
    });
  });

  it('borrar un juego borra sus etiquetas; un nivel en uso no se puede borrar', async () => {
    await enTransaccion(async () => {
      const juego = await crearJuego();
      const nivel = await idNivel('Secundaria');
      await db.query(`INSERT INTO product_levels (product_id, level_id) VALUES ($1, $2)`, [juego, nivel]);
      expect(await codigoDeError(`DELETE FROM levels WHERE id = $1`, [nivel])).toBe(FK_VIOLADA);
      await db.query(`DELETE FROM products WHERE id = $1`, [juego]);
      const r = await db.query(`SELECT 1 FROM product_levels WHERE product_id = $1`, [juego]);
      expect(r.rows).toHaveLength(0);
    });
  });

  it('el perfil docente admite varios niveles, incluido Superior / Adultos (CU-05 RN-05.3)', async () => {
    await enTransaccion(async () => {
      const u = primeraFila(
        await db.query<{ id: string }>(
          `INSERT INTO users (email, password_hash, full_name) VALUES ('perfil-v2@x.com', 'h', 'Docente') RETURNING id`,
        ),
      ).id;
      await db.query(`INSERT INTO teacher_profiles (user_id) VALUES ($1)`, [u]);
      for (const n of ['Primaria', 'Superior / Adultos']) {
        await db.query(`INSERT INTO teacher_profile_levels (teacher_user_id, level_id) VALUES ($1, $2)`, [
          u,
          await idNivel(n),
        ]);
      }
      const r = await db.query(`SELECT 1 FROM teacher_profile_levels WHERE teacher_user_id = $1`, [u]);
      expect(r.rows).toHaveLength(2);
    });
  });
});

// ── 0024 ─────────────────────────────────────────────────────────────────────
describe('0024 · columnas v2 de editoriales y juegos (CU-07, CU-08, CU-30)', () => {
  const CHECK = '23514';

  it('el slug de editorial es único y el margen interno queda entre 0 y 100', async () => {
    await enTransaccion(async () => {
      await db.query(`INSERT INTO editorial_partners (name, slug) VALUES ('Ed A', 'ed-a')`);
      expect(await codigoDeError(`INSERT INTO editorial_partners (name, slug) VALUES ('Ed B', 'ed-a')`)).toBe(
        UNIQUE_VIOLADO,
      );
      expect(
        await codigoDeError(`INSERT INTO editorial_partners (name, wholesale_margin_pct) VALUES ('Ed C', 120)`),
      ).toBe(CHECK);
    });
  });

  it('editar una editorial actualiza updated_at', async () => {
    await enTransaccion(async () => {
      const id = primeraFila(
        await db.query<{ id: string }>(
          `INSERT INTO editorial_partners (name, updated_at) VALUES ('Ed D', now() - interval '1 day') RETURNING id`,
        ),
      ).id;
      const r = await db.query<{ reciente: boolean }>(
        `UPDATE editorial_partners SET description = 'x' WHERE id = $1
         RETURNING updated_at > now() - interval '1 minute' AS reciente`,
        [id],
      );
      expect(primeraFila(r).reciente).toBe(true);
    });
  });

  it('rangos de edad y jugadores coherentes; SKU único', async () => {
    await enTransaccion(async () => {
      const a = await crearJuego();
      const b = await crearJuego();
      expect(await codigoDeError(`UPDATE products SET min_age = 10, max_age = 8 WHERE id = $1`, [a])).toBe(CHECK);
      expect(await codigoDeError(`UPDATE products SET min_players = 4, max_players = 2 WHERE id = $1`, [a])).toBe(
        CHECK,
      );
      expect(await codigoDeError(`UPDATE products SET min_age = 2 WHERE id = $1`, [a])).toBe(CHECK);
      await db.query(`UPDATE products SET sku = 'MAT01' WHERE id = $1`, [a]);
      expect(await codigoDeError(`UPDATE products SET sku = 'MAT01' WHERE id = $1`, [b])).toBe(UNIQUE_VIOLADO);
    });
  });
});
