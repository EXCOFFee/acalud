import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';

// Auditoría del 09/12/2026, B-1: Postgres no indexa solo las claves foráneas. Sin índice, cada
// JOIN por esa columna y cada borrado en cascada del padre recorre la tabla hija entera.
let ctx: CtxApp;

beforeAll(async () => {
  ctx = await levantarApp();
});

afterAll(async () => {
  await ctx?.detener();
});

describe('B-1 · toda clave foránea tiene un índice que la empieza', () => {
  it('ninguna FK del esquema public queda sin índice con sus columnas como prefijo', async () => {
    // Un índice sirve a la FK solo si sus primeras columnas son las de la FK (en cualquier orden):
    // `(user_id, product_id)` no ayuda a buscar por `product_id`.
    const { rows } = await ctx.pg.query<{ fk: string }>(`
      SELECT format('%s(%s)', c.conrelid::regclass, string_agg(a.attname, ', ' ORDER BY a.attnum)) AS fk
      FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace AND n.nspname = 'public'
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
      WHERE c.contype = 'f'
        AND NOT EXISTS (
          SELECT 1 FROM pg_index i
          WHERE i.indrelid = c.conrelid
            AND (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey
        )
      GROUP BY c.oid, c.conrelid
      ORDER BY 1`);
    expect(rows.map((r) => r.fk)).toEqual([]);
  });
});

describe('B-2 · retiro de game_progress (migración 0056)', () => {
  const sql0056 = readFileSync(resolve(process.cwd(), '../../infra/migrations/0056_indices_fk_y_game_progress.sql'), 'utf8');
  const existe = async (): Promise<boolean> =>
    (await ctx.pg.query<{ t: string | null }>(`SELECT to_regclass('public.game_progress')::text AS t`)).rows[0]?.t !== null;

  it('la migración la borró (estaba vacía) y volver a correrla no falla', async () => {
    expect(await existe()).toBe(false);
    await ctx.pg.query(sql0056);
    expect(await existe()).toBe(false);
  });

  it('si la tabla tuviera filas, la migración no falla y la conserva', async () => {
    await ctx.pg.query(`CREATE TABLE game_progress (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product_id uuid NOT NULL)`);
    try {
      await ctx.pg.query(`INSERT INTO game_progress (product_id) VALUES (gen_random_uuid())`);
      await ctx.pg.query(sql0056);
      expect(await existe()).toBe(true);
      await ctx.pg.query(`DELETE FROM game_progress`);
      await ctx.pg.query(sql0056);
      expect(await existe()).toBe(false);
    } finally {
      await ctx.pg.query(`DROP TABLE IF EXISTS game_progress`);
    }
  });
});
