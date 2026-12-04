import { randomUUID } from 'node:crypto';
import type { CtxApp } from './app';
import { cuerpoInstitucion } from './institucion';

/**
 * Escenarios B2B por el flujo REAL de la API (CU-17 → CU-33 → CU-18), para los specs de Backoffice
 * que necesitan una suscripción (CU-34). Sin atajos por SQL salvo lo que todavía no tiene CU.
 */
const PW = 'correcta-bateria-caballo-grapa';
const PDF = Buffer.from('%PDF-1.4\n% comprobante\n%%EOF\n');

export const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

export interface Cuenta {
  token: string;
  email: string;
  id: string;
}

export function escenariosB2B(ctx: CtxApp) {
  async function cuenta(rol: 'docente' | 'admin' = 'docente'): Promise<Cuenta> {
    const email = `${randomUUID()}@escuela.edu.ar`;
    await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, nombre: 'Elena', apellido: 'Encargada' });
    await ctx.pg.query(`UPDATE users SET email_verified = true, role = $2 WHERE email = $1`, [email, rol]);
    const token = (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
    const id = (await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email])).rows[0]!.id;
    return { token, email, id };
  }

  async function dia(delta = 0): Promise<string> {
    const r = await ctx.pg.query<{ d: string }>(
      `SELECT to_char((now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + $1::int, 'YYYY-MM-DD') AS d`,
      [delta],
    );
    return r.rows[0]!.d;
  }

  /** Juego activo de Primaria con SKU, con `copias` ejemplares en depósito e intactos. */
  async function juego(nombre: string, copias = 0): Promise<string> {
    const nivel = (await ctx.pg.query<{ id: string }>(`SELECT id FROM levels WHERE name = 'Primaria'`)).rows[0]!.id;
    const sku = `S${randomUUID().slice(0, 7).toUpperCase()}`;
    const id = (
      await ctx.pg.query<{ id: string }>(
        `INSERT INTO products (name, sku, price, weight_grams, stock, is_active) VALUES ($1, $2, 9999, 500, 5, true) RETURNING id`,
        [nombre, sku],
      )
    ).rows[0]!.id;
    await ctx.pg.query(`INSERT INTO product_levels (product_id, level_id) VALUES ($1, $2)`, [id, nivel]);
    for (let i = 1; i <= copias; i++) {
      await ctx.pg.query(`INSERT INTO physical_copies (product_id, asset_code, acquired_at) VALUES ($1, $2, current_date - $3::int)`, [
        id,
        `ACA-${sku}-${String(i).padStart(4, '0')}`,
        copias - i, // el 0001 es el más antiguo (FIFO)
      ]);
    }
    return id;
  }

  /**
   * Escuela con una suscripción pending_payment: solicitud (CU-17), presupuesto emitido (CU-33) y
   * aprobación con comprobante de transferencia (CU-18).
   */
  async function suscripcion(admin: string, items: { juego: string; cantidad: number }[], opciones: { ciclo?: 'monthly' | 'annual'; nombre?: string } = {}) {
    const encargado = await cuenta();
    const inst = await ctx.request
      .post('/api/v1/instituciones')
      .set(bearer(encargado.token))
      .send(cuerpoInstitucion({ nombre_legal: opciones.nombre ?? `Escuela ${randomUUID().slice(0, 6)}`, entidad_facturacion: 'Cooperadora Escolar' }));
    const institucionId = inst.body.institucion_id as string;
    const lineas = items.map((i) => ({ producto_id: i.juego, cantidad: i.cantidad }));
    const sol = await ctx.request
      .post(`/api/v1/instituciones/${institucionId}/cotizaciones`)
      .set(bearer(encargado.token))
      .send({ paquete_id: null, ciclo: opciones.ciclo ?? 'monthly', jornadas: 2, items: lineas });
    const cotizacionId = sol.body.cotizacion_id as string;
    const emi = await ctx.request
      .post(`/api/v1/admin/cotizaciones/${cotizacionId}/emision`)
      .set(bearer(admin))
      .send({ ciclo: opciones.ciclo ?? 'monthly', jornadas: 2, precio: 30000, valida_hasta: await dia(10), items: lineas, confirmar_flota_insuficiente: true });
    if (emi.status !== 200) throw new Error(`emisión: ${emi.status} ${JSON.stringify(emi.body)}`);
    const apr = await ctx.request
      .post(`/api/v1/instituciones/${institucionId}/cotizaciones/${cotizacionId}/aprobacion`)
      .set(bearer(encargado.token))
      .field('metodo', 'transfer')
      .field('acepta_comodato', 'true')
      .attach('comprobante', PDF, 'c.pdf');
    if (apr.status !== 201) throw new Error(`aprobación: ${apr.status} ${JSON.stringify(apr.body)}`);
    return {
      institucionId,
      encargado,
      cotizacionId,
      numero: sol.body.numero as number,
      suscripcionId: apr.body.suscripcion_id as string,
    };
  }

  return { cuenta, dia, juego, suscripcion };
}
