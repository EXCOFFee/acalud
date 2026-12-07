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
  'institution_levels',
  'ludoteca_packages',
  'ludoteca_package_items',
  'supplier_purchases',
  'supplier_purchase_items',
  'b2b_quotes',
  'b2b_quote_items',
  'subscriptions',
  'subscription_payments',
  'physical_copies',
  'physical_loans',
  'service_tickets',
  'retrieval_items',
  'pi_form_templates',
  'pi_form_fields',
  'session_field_answers',
  'reviews',
  'review_reports',
  'institution_members',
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
        await codigoDeError(`INSERT INTO editorial_partners (name, slug, wholesale_margin_pct) VALUES ('Ed C', 'ed-c', 120)`),
      ).toBe(CHECK);
    });
  });

  it('editar una editorial actualiza updated_at', async () => {
    await enTransaccion(async () => {
      const id = primeraFila(
        await db.query<{ id: string }>(
          `INSERT INTO editorial_partners (name, slug, updated_at) VALUES ('Ed D', 'ed-d', now() - interval '1 day') RETURNING id`,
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

// ── 0025 ─────────────────────────────────────────────────────────────────────
describe('0025 · institución B2B y paquetes base (CU-16, CU-17, CU-30, RN-08)', () => {
  const CHECK = '23514';

  async function crearInstitucion(): Promise<string> {
    const cuit = `30-${Math.floor(10_000_000 + Math.random() * 89_999_999)}-9`;
    const r = await db.query<{ id: string }>(
      `INSERT INTO institutions (legal_name, tax_id, email) VALUES ('Escuela v2', $1, $2) RETURNING id`,
      [cuit, `${cuit}@escuela.edu.ar`],
    );
    return primeraFila(r).id;
  }

  it('una escuela puede tener varios niveles B2B, pero no Superior / Adultos (RN-08, trigger)', async () => {
    await enTransaccion(async () => {
      const esc = await crearInstitucion();
      for (const n of ['Primaria', 'Secundaria']) {
        await db.query(`INSERT INTO institution_levels (institution_id, level_id) VALUES ($1, $2)`, [
          esc,
          await idNivel(n),
        ]);
      }
      expect(
        await codigoDeError(`INSERT INTO institution_levels (institution_id, level_id) VALUES ($1, $2)`, [
          esc,
          await idNivel('Superior / Adultos'),
        ]),
      ).toBe(CHECK);
    });
  });

  it('un paquete base solo apunta a un nivel B2B (RN-08) y no admite precios negativos', async () => {
    await enTransaccion(async () => {
      const insertar = async (nivel: string, mensual: number): Promise<string | undefined> =>
        codigoDeError(
          `INSERT INTO ludoteca_packages (name, description, target_level_id, base_monthly_price, base_annual_price)
           VALUES ($1, 'Paquete orientativo', $2, $3, 1000)`,
          [`Paquete ${nivel} ${mensual}`, await idNivel(nivel), mensual],
        );
      expect(await insertar('Primaria', 100)).toBeUndefined();
      expect(await insertar('Superior / Adultos', 100)).toBe(CHECK);
      expect(await insertar('Secundaria', -1)).toBe(CHECK);
    });
  });

  it('management_type solo admite estatal o privada', async () => {
    await enTransaccion(async () => {
      const esc = await crearInstitucion();
      expect(await codigoDeError(`UPDATE institutions SET management_type = 'mixta' WHERE id = $1`, [esc])).toBe(CHECK);
      expect(
        await codigoDeError(`UPDATE institutions SET management_type = 'privada' WHERE id = $1`, [esc]),
      ).toBeUndefined();
    });
  });
});

// ── 0026 ─────────────────────────────────────────────────────────────────────
describe('0026 · compras mayoristas e inventario segregado (CU-31, RN-10)', () => {
  const CHECK = '23514';

  async function crearCompra(): Promise<string> {
    const admin = primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, full_name, role)
         VALUES (gen_random_uuid() || '@acalud.test', 'h', 'Admin', 'admin') RETURNING id`,
      ),
    ).id;
    const ed = primeraFila(
      await db.query<{ id: string }>(`INSERT INTO editorial_partners (name, slug) VALUES (gen_random_uuid()::text, gen_random_uuid()::text) RETURNING id`),
    ).id;
    return primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO supplier_purchases (editorial_partner_id, recorded_by_user_id, total_cost)
         VALUES ($1, $2, 0) RETURNING id`,
        [ed, admin],
      ),
    ).id;
  }

  it('RN-10: lo asignado a B2C + comodato debe sumar exactamente el total del lote', async () => {
    await enTransaccion(async () => {
      const compra = await crearCompra();
      const juego = await crearJuego();
      const linea = (total: number, b2c: number, comodato: number): Promise<string | undefined> =>
        codigoDeError(
          `INSERT INTO supplier_purchase_items
             (supplier_purchase_id, product_id, qty_total, qty_allocated_retail, qty_allocated_comodato, unit_cost)
           VALUES ($1, $2, $3, $4, $5, 1500)`,
          [compra, juego, total, b2c, comodato],
        );
      expect(await linea(10, 6, 3)).toBe(CHECK);
      expect(await linea(10, 6, 4)).toBeUndefined();
    });
  });

  it('el costo de línea lo calcula la base (cantidad × costo unitario)', async () => {
    await enTransaccion(async () => {
      const compra = await crearCompra();
      const r = await db.query<{ line_cost: string }>(
        `INSERT INTO supplier_purchase_items
           (supplier_purchase_id, product_id, qty_total, qty_allocated_retail, unit_cost)
         VALUES ($1, $2, 4, 4, 1250.50) RETURNING line_cost`,
        [compra, await crearJuego()],
      );
      expect(primeraFila(r).line_cost).toBe('5002.00');
      expect(
        await codigoDeError(`UPDATE supplier_purchase_items SET line_cost = 1 WHERE supplier_purchase_id = $1`, [compra]),
      ).toBe('428C9');
    });
  });
});

// ── 0027 ─────────────────────────────────────────────────────────────────────
describe('0027 · cotizaciones, suscripciones y pagos B2B (CU-17, 18, 33, 34, 37)', () => {
  const CHECK = '23514';

  /** Escuela + encargado (miembro) + cotización; devuelve los ids. */
  async function escenarioB2B(): Promise<{ institucion: string; miembro: string; cotizacion: string }> {
    const cuit = `30-${Math.floor(10_000_000 + Math.random() * 89_999_999)}-9`;
    const institucion = primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO institutions (legal_name, tax_id, email) VALUES ('Escuela B2B', $1, $2) RETURNING id`,
        [cuit, `${cuit}@escuela.edu.ar`],
      ),
    ).id;
    const miembro = primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO institution_members (institution_id, invited_email, status, role)
         VALUES ($1, 'encargado@escuela.edu.ar', 'active', 'encargado') RETURNING id`,
        [institucion],
      ),
    ).id;
    const cotizacion = primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO b2b_quotes (institution_id, requested_by_member_id, billing_cycle)
         VALUES ($1, $2, 'monthly') RETURNING id`,
        [institucion, miembro],
      ),
    ).id;
    return { institucion, miembro, cotizacion };
  }

  async function crearSuscripcion(): Promise<string> {
    const e = await escenarioB2B();
    return primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO subscriptions (institution_id, quote_id, billing_cycle, agreed_price)
         VALUES ($1, $2, 'monthly', 50000) RETURNING id`,
        [e.institucion, e.cotizacion],
      ),
    ).id;
  }

  it('CU-33 RN-33.1: no se emite (sent) una cotización sin precio, vigencia ni PDF (0038)', async () => {
    await enTransaccion(async () => {
      const { cotizacion } = await escenarioB2B();
      expect(await codigoDeError(`UPDATE b2b_quotes SET status = 'sent' WHERE id = $1`, [cotizacion])).toBe(CHECK);
      expect(
        await codigoDeError(
          `UPDATE b2b_quotes SET status = 'sent', custom_price = 50000, valid_until = CURRENT_DATE + 30 WHERE id = $1`,
          [cotizacion],
        ),
      ).toBe(CHECK);
      expect(
        await codigoDeError(
          `UPDATE b2b_quotes SET status = 'sent', custom_price = 50000, valid_until = CURRENT_DATE + 30,
                  pdf_url = 'inst/cot/presupuesto-1.pdf' WHERE id = $1`,
          [cotizacion],
        ),
      ).toBeUndefined();
    });
  });

  it('CU-17 RN-17.2: un juego no se repite dentro de una cotización', async () => {
    await enTransaccion(async () => {
      const { cotizacion } = await escenarioB2B();
      const juego = await crearJuego();
      const item = `INSERT INTO b2b_quote_items (quote_id, product_id, quantity) VALUES ($1, $2, 2)`;
      await db.query(item, [cotizacion, juego]);
      expect(await codigoDeError(item, [cotizacion, juego])).toBe(UNIQUE_VIOLADO);
    });
  });

  it('RN-18.2: una cotización origina una sola suscripción; V3: existe el estado cancelled', async () => {
    await enTransaccion(async () => {
      const e = await escenarioB2B();
      const sus = `INSERT INTO subscriptions (institution_id, quote_id, billing_cycle, agreed_price)
                   VALUES ($1, $2, 'annual', 1) RETURNING id`;
      const id = primeraFila(await db.query<{ id: string }>(sus, [e.institucion, e.cotizacion])).id;
      expect(await codigoDeError(sus, [e.institucion, e.cotizacion])).toBe(UNIQUE_VIOLADO);
      expect(await codigoDeError(`UPDATE subscriptions SET status = 'cancelled' WHERE id = $1`, [id])).toBeUndefined();
      expect(await codigoDeError(`UPDATE subscriptions SET status = 'suspendida' WHERE id = $1`, [id])).toBe(CHECK);
    });
  });

  it('RN-37.2: un solo comprobante vigente por período; uno rechazado no bloquea el reemplazo', async () => {
    await enTransaccion(async () => {
      const sus = await crearSuscripcion();
      const pago = (estado: string, motivo: string | null): Promise<string | undefined> =>
        codigoDeError(
          `INSERT INTO subscription_payments
             (subscription_id, period_start, period_end, amount, payment_method, status, rejection_reason)
           VALUES ($1, '2027-03-01', '2027-03-31', 50000, 'transfer', $2, $3)`,
          [sus, estado, motivo],
        );
      expect(await pago('rejected', 'El comprobante es ilegible')).toBeUndefined();
      expect(await pago('pending_review', null)).toBeUndefined();
      expect(await pago('pending_review', null)).toBe(UNIQUE_VIOLADO);
    });
  });

  it('N2: rechazado exige motivo y solo un rechazado puede tenerlo', async () => {
    await enTransaccion(async () => {
      const sus = await crearSuscripcion();
      const pago = (estado: string, motivo: string | null): Promise<string | undefined> =>
        codigoDeError(
          `INSERT INTO subscription_payments
             (subscription_id, period_start, period_end, amount, payment_method, status, rejection_reason)
           VALUES ($1, '2027-04-01', '2027-04-30', 50000, 'purchase_order', $2, $3)`,
          [sus, estado, motivo],
        );
      expect(await pago('rejected', null)).toBe(CHECK);
      expect(await pago('rejected', '   ')).toBe(CHECK);
      expect(await pago('approved', 'no corresponde')).toBe(CHECK);
    });
  });
});

// ── 0028 ─────────────────────────────────────────────────────────────────────
describe('0028 · flota en comodato (CU-19, 20, 23, 24, 31, 34; RN-03, RN-04, RN-11; V3, V4, V5)', () => {
  const CHECK = '23514';

  /** Escuela con encargado, docente y suscripción activa. */
  async function ludoteca(): Promise<{ sus: string; encargado: string; docente: string; juego: string }> {
    const cuit = `30-${Math.floor(10_000_000 + Math.random() * 89_999_999)}-9`;
    const esc = primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO institutions (legal_name, tax_id, email) VALUES ('Escuela flota', $1, $2) RETURNING id`,
        [cuit, `${cuit}@escuela.edu.ar`],
      ),
    ).id;
    const miembro = async (email: string, admin: boolean): Promise<string> =>
      primeraFila(
        await db.query<{ id: string }>(
          `INSERT INTO institution_members (institution_id, invited_email, status, role)
           VALUES ($1, $2, 'active', $3) RETURNING id`,
          [esc, email, admin ? 'encargado' : 'docente'],
        ),
      ).id;
    const encargado = await miembro('enc@escuela.edu.ar', true);
    const docente = await miembro('doc@escuela.edu.ar', false);
    const cot = primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO b2b_quotes (institution_id, requested_by_member_id, billing_cycle) VALUES ($1, $2, 'monthly') RETURNING id`,
        [esc, encargado],
      ),
    ).id;
    const sus = primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO subscriptions (institution_id, quote_id, billing_cycle, agreed_price, status)
         VALUES ($1, $2, 'monthly', 1, 'active') RETURNING id`,
        [esc, cot],
      ),
    ).id;
    return { sus, encargado, docente, juego: await crearJuego() };
  }

  async function ejemplar(juego: string, sus: string | null, ubicacion: string, estado = 'intact'): Promise<string> {
    return primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO physical_copies (product_id, asset_code, current_subscription_id, location_status, condition_status)
         VALUES ($1, 'ACA-' || gen_random_uuid(), $2, $3, $4) RETURNING id`,
        [juego, sus, ubicacion, estado],
      ),
    ).id;
  }

  it('RN-34.1: un ejemplar en depósito no tiene suscripción; uno en la escuela sí', async () => {
    await enTransaccion(async () => {
      const l = await ludoteca();
      const ins = `INSERT INTO physical_copies (product_id, asset_code, current_subscription_id, location_status)
                   VALUES ($1, 'ACA-' || gen_random_uuid(), $2, $3)`;
      expect(await codigoDeError(ins, [l.juego, l.sus, 'warehouse'])).toBe(CHECK);
      expect(await codigoDeError(ins, [l.juego, null, 'assigned_to_school'])).toBe(CHECK);
      expect(await codigoDeError(ins, [l.juego, l.sus, 'assigned_to_school'])).toBeUndefined();
    });
  });

  it('V4: perdido o pasado a la tienda queda sin suscripción y retirado', async () => {
    await enTransaccion(async () => {
      const l = await ludoteca();
      const ins = `INSERT INTO physical_copies (product_id, asset_code, location_status, condition_status)
                   VALUES ($1, 'ACA-' || gen_random_uuid(), $2, $3)`;
      expect(await codigoDeError(ins, [l.juego, 'lost', 'damaged'])).toBe(CHECK);
      expect(await codigoDeError(ins, [l.juego, 'lost', 'retired'])).toBeUndefined();
      expect(await codigoDeError(ins, [l.juego, 'transferred_to_retail', 'retired'])).toBeUndefined();
    });
  });

  it('RN-04 (trigger): solo se presta un ejemplar en estantería, sano y de esa suscripción', async () => {
    await enTransaccion(async () => {
      const l = await ludoteca();
      const prestar = (copia: string): Promise<string | undefined> =>
        codigoDeError(
          `INSERT INTO physical_loans (subscription_id, physical_copy_id, teacher_member_id, handled_by_member_id, course_group)
           VALUES ($1, $2, $3, $4, '3° B')`,
          [l.sus, copia, l.docente, l.encargado],
        );
      expect(await prestar(await ejemplar(l.juego, null, 'warehouse'))).toBe(CHECK);
      expect(await prestar(await ejemplar(l.juego, l.sus, 'assigned_to_school', 'damaged'))).toBe(CHECK);
      const otra = await ludoteca();
      expect(await prestar(await ejemplar(otra.juego, otra.sus, 'assigned_to_school'))).toBe(CHECK);

      const buena = await ejemplar(l.juego, l.sus, 'assigned_to_school');
      expect(await prestar(buena)).toBeUndefined();
      // RN-23.1: un solo préstamo abierto por ejemplar.
      expect(await prestar(buena)).toBe(UNIQUE_VIOLADO);
    });
  });

  it('RN-19.1 y V5: mantenimiento exige ejemplar; "fuera de cupo" solo para jornadas', async () => {
    await enTransaccion(async () => {
      const l = await ludoteca();
      const ticket = (tipo: string, copia: string | null, fueraDeCupo: boolean): Promise<string | undefined> =>
        codigoDeError(
          `INSERT INTO service_tickets (subscription_id, created_by_member_id, physical_copy_id, ticket_type, description, is_over_quota)
           VALUES ($1, $2, $3, $4, 'Detalle', $5)`,
          [l.sus, l.encargado, copia, tipo, fueraDeCupo],
        );
      expect(await ticket('maintenance', null, false)).toBe(CHECK);
      expect(await ticket('special_workshop', null, true)).toBeUndefined();
      expect(await ticket('maintenance', await ejemplar(l.juego, l.sus, 'assigned_to_school'), true)).toBe(CHECK);
    });
  });

  it('RN-03/RN-11 (trigger): no se cierra con ejemplares vinculados ni con el acta sin conciliar', async () => {
    await enTransaccion(async () => {
      const l = await ludoteca();
      const copia = await ejemplar(l.juego, l.sus, 'pending_retrieval');
      const cerrar = (): Promise<string | undefined> =>
        codigoDeError(`UPDATE subscriptions SET status = 'closed' WHERE id = $1`, [l.sus]);
      expect(await cerrar()).toBe(CHECK);

      const ticket = primeraFila(
        await db.query<{ id: string }>(
          `INSERT INTO service_tickets (subscription_id, ticket_type, description) VALUES ($1, 'retrieval', 'Retiro') RETURNING id`,
          [l.sus],
        ),
      ).id;
      await db.query(`INSERT INTO retrieval_items (service_ticket_id, physical_copy_id) VALUES ($1, $2)`, [ticket, copia]);
      await db.query(
        `UPDATE physical_copies SET current_subscription_id = NULL, location_status = 'warehouse' WHERE id = $1`,
        [copia],
      );
      expect(await cerrar()).toBe(CHECK); // acta sin verificar

      await db.query(
        `UPDATE retrieval_items SET received_condition = 'intact', verified_at = now() WHERE physical_copy_id = $1`,
        [copia],
      );
      expect(await cerrar()).toBeUndefined();
    });
  });

  it('V3: tampoco se cancela una suscripción que tiene ejemplares asignados', async () => {
    await enTransaccion(async () => {
      const l = await ludoteca();
      await ejemplar(l.juego, l.sus, 'assigned_to_school');
      expect(await codigoDeError(`UPDATE subscriptions SET status = 'cancelled' WHERE id = $1`, [l.sus])).toBe(CHECK);
    });
  });
});

// ── 0029 ─────────────────────────────────────────────────────────────────────
describe('0029 · cuestionario del PI (CU-25..29; RN-05, RN-25.1)', () => {
  const CHECK = '23514';

  async function escuelaConEncargado(): Promise<{ esc: string; encargado: string }> {
    const cuit = `30-${Math.floor(10_000_000 + Math.random() * 89_999_999)}-9`;
    const esc = primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO institutions (legal_name, tax_id, email) VALUES ('Escuela PI', $1, $2) RETURNING id`,
        [cuit, `${cuit}@escuela.edu.ar`],
      ),
    ).id;
    const encargado = primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO institution_members (institution_id, invited_email, status, role)
         VALUES ($1, 'pi@escuela.edu.ar', 'active', 'encargado') RETURNING id`,
        [esc],
      ),
    ).id;
    return { esc, encargado };
  }

  const plantilla = (esc: string, encargado: string, version: number, activa: boolean): Promise<string | undefined> =>
    codigoDeError(
      `INSERT INTO pi_form_templates (institution_id, version_number, title, is_active, created_by_member_id)
       VALUES ($1, $2, 'Seguimiento', $3, $4)`,
      [esc, version, activa, encargado],
    );

  it('RN-05: una sola versión activa por escuela y sin números de versión repetidos', async () => {
    await enTransaccion(async () => {
      const { esc, encargado } = await escuelaConEncargado();
      expect(await plantilla(esc, encargado, 1, true)).toBeUndefined();
      expect(await plantilla(esc, encargado, 2, true)).toBe(UNIQUE_VIOLADO);
      expect(await plantilla(esc, encargado, 1, false)).toBe(UNIQUE_VIOLADO);
      expect(await plantilla(esc, encargado, 2, false)).toBeUndefined();
    });
  });

  it('RN-25.1: tipos de campo válidos; las opciones múltiples exigen al menos 2 opciones', async () => {
    await enTransaccion(async () => {
      const { esc, encargado } = await escuelaConEncargado();
      const tpl = primeraFila(
        await db.query<{ id: string }>(
          `INSERT INTO pi_form_templates (institution_id, version_number, title, created_by_member_id)
           VALUES ($1, 1, 'Seguimiento', $2) RETURNING id`,
          [esc, encargado],
        ),
      ).id;
      const campo = (clave: string, tipo: string, opciones: string | null): Promise<string | undefined> =>
        codigoDeError(
          `INSERT INTO pi_form_fields (template_id, field_key, label, field_type, options_json)
           VALUES ($1, $2, 'Pregunta', $3, $4::jsonb)`,
          [tpl, clave, tipo, opciones],
        );
      expect(await campo('a', 'texto_largo', null)).toBe(CHECK);
      expect(await campo('b', 'single_choice', '["Sí"]')).toBe(CHECK);
      expect(await campo('c', 'single_choice', '["Sí","No"]')).toBeUndefined();
      expect(await campo('c', 'boolean', null)).toBe(UNIQUE_VIOLADO);
    });
  });
});

// ── 0030 ─────────────────────────────────────────────────────────────────────
describe('0030 · reseñas verificadas y reportes (CU-07, CU-15, CU-35; RN-06; V7)', () => {
  const CHECK = '23514';

  async function usuario(): Promise<string> {
    return primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, full_name) VALUES (gen_random_uuid() || '@x.com', 'h', 'Docente') RETURNING id`,
      ),
    ).id;
  }

  async function escuela(): Promise<string> {
    const cuit = `30-${Math.floor(10_000_000 + Math.random() * 89_999_999)}-9`;
    return primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO institutions (legal_name, tax_id, email) VALUES ('Escuela reseña', $1, $2) RETURNING id`,
        [cuit, `${cuit}@escuela.edu.ar`],
      ),
    ).id;
  }

  const COMENTARIO = 'Funcionó muy bien con 4° grado para trabajar fracciones.';

  async function resenaEscuela(u: string, juego: string, esc: string): Promise<string> {
    return primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO reviews (user_id, product_id, verification_source, institution_id, level_applied_id, rating, comment)
         VALUES ($1, $2, 'b2b_ludoteca', $3, $4, 5, $5) RETURNING id`,
        [u, juego, esc, await idNivel('Primaria'), COMENTARIO],
      ),
    ).id;
  }

  it('RN-06: una reseña por usuario y producto; la fuente de verificación debe estar respaldada', async () => {
    await enTransaccion(async () => {
      const u = await usuario();
      const juego = await crearJuego();
      const nivel = await idNivel('Primaria');
      expect(
        await codigoDeError(
          `INSERT INTO reviews (user_id, product_id, verification_source, level_applied_id, rating, comment)
           VALUES ($1, $2, 'b2c_order', $3, 4, $4)`,
          [u, juego, nivel, COMENTARIO],
        ),
      ).toBe(CHECK);
      await resenaEscuela(u, juego, await escuela());
      expect(
        await codigoDeError(
          `INSERT INTO reviews (user_id, product_id, verification_source, institution_id, level_applied_id, rating, comment)
           VALUES ($1, $2, 'b2b_ludoteca', $3, $4, 3, $5)`,
          [u, juego, await escuela(), nivel, COMENTARIO],
        ),
      ).toBe(UNIQUE_VIOLADO);
    });
  });

  it('RN-15.3: comentario de al menos 15 caracteres y puntaje entre 1 y 5', async () => {
    await enTransaccion(async () => {
      const u = await usuario();
      const ins = (puntaje: number, texto: string): Promise<string | undefined> =>
        codigoDeError(
          `INSERT INTO reviews (user_id, product_id, verification_source, institution_id, level_applied_id, rating, comment)
           VALUES ($1, gen_random_uuid(), 'b2b_ludoteca', gen_random_uuid(), gen_random_uuid(), $2, $3)`,
          [u, puntaje, texto],
        );
      expect(await ins(5, 'Muy bueno     ')).toBe(CHECK);
      expect(await ins(6, COMENTARIO)).toBe(CHECK);
    });
  });

  it('RN-35.1: ocultar una reseña obliga a quitarle el aval; un reporte (flagged) no se lo quita', async () => {
    await enTransaccion(async () => {
      const r = await resenaEscuela(await usuario(), await crearJuego(), await escuela());
      await db.query(`UPDATE reviews SET is_institutional_badge = true WHERE id = $1`, [r]);
      expect(await codigoDeError(`UPDATE reviews SET moderation_status = 'flagged' WHERE id = $1`, [r])).toBeUndefined();
      expect(await codigoDeError(`UPDATE reviews SET moderation_status = 'hidden' WHERE id = $1`, [r])).toBe(CHECK);
      expect(
        await codigoDeError(
          `UPDATE reviews SET moderation_status = 'hidden', is_institutional_badge = false WHERE id = $1`,
          [r],
        ),
      ).toBeUndefined();
    });
  });

  it('V7: cada usuario reporta una misma reseña una sola vez', async () => {
    await enTransaccion(async () => {
      const r = await resenaEscuela(await usuario(), await crearJuego(), await escuela());
      const quien = await usuario();
      await db.query(`INSERT INTO review_reports (review_id, user_id) VALUES ($1, $2)`, [r, quien]);
      expect(await codigoDeError(`INSERT INTO review_reports (review_id, user_id) VALUES ($1, $2)`, [r, quien])).toBe(
        UNIQUE_VIOLADO,
      );
    });
  });
});

// ── 0031 ─────────────────────────────────────────────────────────────────────
describe('0031 · órdenes B2C v2 (CU-12, CU-13, CU-32; RN-32.1)', () => {
  const CHECK = '23514';

  async function orden(): Promise<string> {
    const u = primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, full_name) VALUES (gen_random_uuid() || '@x.com', 'h', 'Comprador') RETURNING id`,
      ),
    ).id;
    return primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO orders (order_number, order_type, user_id, shipping_street, shipping_method)
         VALUES (gen_random_uuid()::text, 'b2c', $1, 'Calle 1', 'home_delivery') RETURNING id`,
        [u],
      ),
    ).id;
  }

  it('las órdenes existentes quedan como Mercado Pago y existe el estado preparing', async () => {
    await enTransaccion(async () => {
      const o = await orden();
      const r = await db.query<{ payment_method: string }>(`SELECT payment_method FROM orders WHERE id = $1`, [o]);
      expect(primeraFila(r).payment_method).toBe('mercado_pago');
      expect(await codigoDeError(`UPDATE orders SET status = 'preparing' WHERE id = $1`, [o])).toBeUndefined();
    });
  });

  it('RN-13.4: el comprobante de transferencia solo en órdenes por transferencia', async () => {
    await enTransaccion(async () => {
      const o = await orden();
      expect(
        await codigoDeError(`UPDATE orders SET transfer_receipt_url = 'https://x/c.pdf' WHERE id = $1`, [o]),
      ).toBe(CHECK);
      expect(
        await codigoDeError(
          `UPDATE orders SET payment_method = 'bank_transfer', transfer_receipt_url = 'https://x/c.pdf' WHERE id = $1`,
          [o],
        ),
      ).toBeUndefined();
      expect(await codigoDeError(`UPDATE orders SET payment_method = 'efectivo' WHERE id = $1`, [o])).toBe(CHECK);
    });
  });
});

// ── 0032 ─────────────────────────────────────────────────────────────────────
describe('0032 · módulo de origen en la auditoría', () => {
  it('acepta los cuatro módulos de v2 y rechaza otros', async () => {
    await enTransaccion(async () => {
      const ins = (modulo: string | null): Promise<string | undefined> =>
        codigoDeError(
          `INSERT INTO audit_log (action, entity_type, entity_id, module) VALUES ('prueba', 'subscriptions', gen_random_uuid(), $1)`,
          [modulo],
        );
      for (const m of ['auth', 'b2c', 'b2b', 'backoffice', null]) expect(await ins(m)).toBeUndefined();
      expect(await ins('ventas')).toBe('23514');
    });
  });
});

// ── 0034 ─────────────────────────────────────────────────────────────────────
describe('0034 · institution_members (CU-21; RN-21.1, RN-21.4; V8, V11)', () => {
  const CHECK = '23514';

  async function escuela(): Promise<string> {
    const cuit = `30-${Math.floor(10_000_000 + Math.random() * 89_999_999)}-9`;
    return primeraFila(
      await db.query<{ id: string }>(
        `INSERT INTO institutions (legal_name, tax_id, email) VALUES ('Escuela 0034', $1, $2) RETURNING id`,
        [cuit, `${cuit}@escuela.edu.ar`],
      ),
    ).id;
  }

  it('la tabla vieja y su enum ya no existen', async () => {
    const r = await db.query<{ tabla: string | null; tipo: string | null }>(
      `SELECT to_regclass('public.institutional_teachers')::text AS tabla,
              to_regtype('public.membership_status')::text AS tipo`,
    );
    expect(primeraFila(r)).toEqual({ tabla: null, tipo: null });
  });

  it('por defecto: rol docente (CU-21 paso 5) y estado invitado; solo valores literales de los CU', async () => {
    await enTransaccion(async () => {
      const esc = await escuela();
      const r = await db.query<{ role: string; status: string }>(
        `INSERT INTO institution_members (institution_id, invited_email) VALUES ($1, 'nuevo@x.com') RETURNING role, status`,
        [esc],
      );
      expect(primeraFila(r)).toEqual({ role: 'docente', status: 'invited' });
      const ins = (rol: string, estado: string): Promise<string | undefined> =>
        codigoDeError(
          `INSERT INTO institution_members (institution_id, invited_email, role, status) VALUES ($1, gen_random_uuid() || '@x.com', $2, $3)`,
          [esc, rol, estado],
        );
      expect(await ins('admin', 'active')).toBe(CHECK);
      expect(await ins('docente', 'unlinked')).toBe(CHECK);
      expect(await ins('encargado', 'revoked')).toBeUndefined();
    });
  });

  it('V8: una sola invitación vigente por correo; revocada no bloquea volver a invitar', async () => {
    await enTransaccion(async () => {
      const esc = await escuela();
      const invitar = (): Promise<string | undefined> =>
        codigoDeError(`INSERT INTO institution_members (institution_id, invited_email) VALUES ($1, 'Profe@X.com')`, [esc]);
      expect(await invitar()).toBeUndefined();
      expect(
        await codigoDeError(`INSERT INTO institution_members (institution_id, invited_email) VALUES ($1, 'profe@x.com')`, [esc]),
      ).toBe(UNIQUE_VIOLADO);
      await db.query(
        `UPDATE institution_members SET status = 'revoked', revoked_at = now() WHERE institution_id = $1`,
        [esc],
      );
      expect(await invitar()).toBeUndefined();
    });
  });
});

// ── 0035 ─────────────────────────────────────────────────────────────────────
describe('0035 · editoriales: nombre único y slug obligatorio (CU-30 A2)', () => {
  it('el nombre es único sin importar mayúsculas y el slug es obligatorio', async () => {
    await enTransaccion(async () => {
      await db.query(`INSERT INTO editorial_partners (name, slug) VALUES ('Ruibal', 'ruibal')`);
      expect(await codigoDeError(`INSERT INTO editorial_partners (name, slug) VALUES ('RUIBAL', 'ruibal-2')`)).toBe(
        UNIQUE_VIOLADO,
      );
      expect(await codigoDeError(`INSERT INTO editorial_partners (name) VALUES ('Sin Slug')`)).toBe('23502');
    });
  });
});

// ── 0036 ─────────────────────────────────────────────────────────────────────
describe('0036 · reglas v2 de productos (RN-07, RN-30.1)', () => {
  it('descuento por volumen: umbral >= 2 y porcentaje > 0, los dos o ninguno', async () => {
    await enTransaccion(async () => {
      const j = await crearJuego();
      const regla = (umbral: number | null, pct: number | null): Promise<string | undefined> =>
        codigoDeError(`UPDATE products SET wholesale_threshold = $2, wholesale_discount_percent = $3 WHERE id = $1`, [j, umbral, pct]);
      expect(await regla(1, 10)).toBe('23514');
      expect(await regla(5, 0)).toBe('23514');
      expect(await regla(5, null)).toBe('23514');
      expect(await regla(5, 10)).toBeUndefined();
      expect(await regla(null, null)).toBeUndefined();
    });
  });

  it('RN-07: un juego de editorial aliada ya no necesita URL de compra externa', async () => {
    await enTransaccion(async () => {
      expect(
        await codigoDeError(
          `INSERT INTO products (name, price, weight_grams, stock, is_active, is_own_brand, external_url) VALUES ('Aliado', 1, 1, 0, true, false, NULL)`,
        ),
      ).toBeUndefined();
    });
  });
});

describe('0054 · fecha de compra mayorista en hora argentina (V92)', () => {
  it('purchase_date nace con la fecha de Buenos Aires aunque la sesión esté en otra zona', async () => {
    await db.query('BEGIN');
    try {
      const admin = primeraFila(
        await db.query<{ id: string }>(
          `INSERT INTO users (email, password_hash, full_name, role)
           VALUES (gen_random_uuid() || '@acalud.test', 'h', 'Admin', 'admin') RETURNING id`,
        ),
      ).id;
      const ed = primeraFila(
        await db.query<{ id: string }>(`INSERT INTO editorial_partners (name, slug) VALUES (gen_random_uuid()::text, gen_random_uuid()::text) RETURNING id`),
      ).id;
      // Kiritimati (UTC+14) está más de 17 h adelantada: con CURRENT_DATE la fecha saldría distinta casi todo el día.
      await db.query(`SET LOCAL TIME ZONE 'Pacific/Kiritimati'`);
      const f = primeraFila(
        await db.query<{ fecha: string; esperada: string }>(
          `WITH c AS (
             INSERT INTO supplier_purchases (editorial_partner_id, recorded_by_user_id, total_cost) VALUES ($1, $2, 0) RETURNING purchase_date)
           SELECT to_char(purchase_date, 'YYYY-MM-DD') AS fecha,
                  to_char((now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, 'YYYY-MM-DD') AS esperada FROM c`,
          [ed, admin],
        ),
      );
      expect(f.fecha).toBe(f.esperada);
    } finally {
      await db.query('ROLLBACK');
    }
  });
});
