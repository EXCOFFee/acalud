import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CtxApp, levantarApp } from './helpers/app';
import { cuerpoInstitucion } from './helpers/institucion';

// CU-33 (v2) · Personalizar y Emitir Presupuesto Formal B2B — lado Backoffice, app real + PostgreSQL real.
const PW = 'Correcta-bateria-caballo-grapa9';

let ctx: CtxApp;
let nivel: Record<string, string>;
let admin: string;
let juegoA: string;
let juegoB: string;
let juegoC: string;
let juegoInactivo: string;
let paquete: string;

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function cuenta(rol: 'buyer' | 'admin' = 'buyer'): Promise<{ token: string; email: string }> {
  const email = `${randomUUID()}@escuela.edu.ar`;
  await ctx.request.post('/api/v1/auth/registro').send({ email, contrasena: PW, confirmar_contrasena: PW, nombre_completo: 'Elena Encargada', acepta_terminos: true });
  await ctx.pg.query(`UPDATE users SET email_verified = true, role = $2 WHERE email = $1`, [email, rol]);
  const token = (await ctx.request.post('/api/v1/auth/sesion').send({ email, contrasena: PW })).body.token as string;
  return { token, email };
}

async function juego(nombre: string, stock: number): Promise<string> {
  const id = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO products (name, sku, price, weight_grams, stock, is_active) VALUES ($1, $2, 9999, 500, $3, true) RETURNING id`,
      [nombre, `SKU-${randomUUID().slice(0, 8)}`, stock],
    )
  ).rows[0]!.id;
  await ctx.pg.query(`INSERT INTO product_levels (product_id, level_id) VALUES ($1, $2)`, [id, nivel['Primaria']]);
  return id;
}

/** Ejemplares de flota de un juego con la ubicación/estado dados (A2: solo cuentan warehouse + intact). */
async function copias(productoId: string, n: number, condicion = 'intact'): Promise<void> {
  for (let i = 0; i < n; i++) {
    await ctx.pg.query(`INSERT INTO physical_copies (product_id, asset_code, condition_status) VALUES ($1, $2, $3)`, [
      productoId,
      `AC-${randomUUID()}`,
      condicion,
    ]);
  }
}

/** Escuela con nombre único + una solicitud (CU-17) desde el paquete base. */
async function solicitud(nombre: string): Promise<{ cotizacionId: string; numero: number; email: string }> {
  const encargado = await cuenta();
  const inst = await ctx.request
    .post('/api/v1/instituciones')
    .set(bearer(encargado.token))
    .send(cuerpoInstitucion({ nombre_legal: nombre }));
  expect(inst.status).toBe(201);
  const res = await ctx.request
    .post(`/api/v1/instituciones/${inst.body.institucion_id}/cotizaciones`)
    .set(bearer(encargado.token))
    .send({
      paquete_id: paquete,
      ciclo: 'annual',
      jornadas: 2,
      items: [
        { producto_id: juegoA, cantidad: 5 },
        { producto_id: juegoB, cantidad: 1 },
      ],
    });
  expect(res.status).toBe(201);
  return { cotizacionId: res.body.cotizacion_id, numero: res.body.numero, email: encargado.email };
}

beforeAll(async () => {
  ctx = await levantarApp();
  const niveles = await ctx.pg.query<{ id: string; name: string }>(`SELECT id, name FROM levels`);
  nivel = Object.fromEntries(niveles.rows.map((n) => [n.name, n.id]));
  juegoA = await juego('Fracciones en juego', 12);
  juegoB = await juego('Geometría viva', 0);
  await copias(juegoA, 3); // 3 en depósito e intactas
  await copias(juegoA, 2, 'damaged'); // no cuentan
  await copias(juegoB, 4);
  juegoC = await juego('Ajedrez escolar', 5);
  await copias(juegoC, 2);
  juegoInactivo = await juego('Descontinuado', 1);
  await ctx.pg.query(`UPDATE products SET is_active = false WHERE id = $1`, [juegoInactivo]);
  paquete = (
    await ctx.pg.query<{ id: string }>(
      `INSERT INTO ludoteca_packages (name, description, target_level_id, base_monthly_price, base_annual_price, included_workshops_qty)
       VALUES ('Ludoteca Primaria', 'Paquete orientativo', $1, 45000, 480000, 2) RETURNING id`,
      [nivel['Primaria']],
    )
  ).rows[0]!.id;
  admin = (await cuenta('admin')).token;
});

afterAll(async () => {
  await ctx?.detener();
});

const bandeja = (token: string, query: Record<string, string | number> = {}) =>
  ctx.request.get('/api/v1/admin/cotizaciones').query(query).set(bearer(token));

describe('CU-33 · bandeja de cotizaciones (pasos 1–3, A1)', () => {
  it('lista con filtros por estado e institución, las solicitadas primero', async () => {
    const sufijo = randomUUID().slice(0, 8);
    const a = await solicitud(`Escuela Bandeja ${sufijo} A`);
    const b = await solicitud(`Escuela Bandeja ${sufijo} B`);
    // Una de las dos ya fue rechazada: debe ir después de las 'requested'.
    await ctx.pg.query(`UPDATE b2b_quotes SET status = 'rejected', admin_notes = 'Fuera de zona' WHERE id = $1`, [b.cotizacionId]);

    const res = await bandeja(admin, { institucion: `Bandeja ${sufijo}` });
    expect(res.status).toBe(200);
    expect(res.body.paginacion.total).toBe(2);
    expect(res.body.datos.map((f: { numero: number }) => f.numero)).toEqual([a.numero, b.numero]);
    expect(res.body.datos[0]).toMatchObject({
      institucion: `Escuela Bandeja ${sufijo} A`,
      estado: 'requested',
      ciclo: 'annual',
      juegos: 2,
      precio: null,
      valida_hasta: null,
    });

    const soloRechazadas = await bandeja(admin, { institucion: `Bandeja ${sufijo}`, estado: 'rejected' });
    expect(soloRechazadas.body.datos.map((f: { id: string }) => f.id)).toEqual([b.cotizacionId]);

    const hoy = new Date().toISOString().slice(0, 10);
    const porFecha = await bandeja(admin, { institucion: `Bandeja ${sufijo}`, desde: hoy, hasta: hoy });
    expect(porFecha.body.paginacion.total).toBe(2);
    const futuro = await bandeja(admin, { institucion: `Bandeja ${sufijo}`, desde: '2999-01-01' });
    expect(futuro.body.paginacion.total).toBe(0);
  });

  it('A1: un usuario sin rol admin no entra (403) y sin sesión, 401', async () => {
    expect((await bandeja((await cuenta()).token)).status).toBe(403);
    expect((await ctx.request.get('/api/v1/admin/cotizaciones')).status).toBe(401);
  });

  it('filtros inválidos → 422', async () => {
    expect((await bandeja(admin, { estado: 'cancelled' })).status).toBe(422);
    expect((await bandeja(admin, { desde: '03/12/2026' })).status).toBe(422);
  });
});

describe('CU-33 · editor del presupuesto (pasos 4–5, A2 informativa)', () => {
  it('contexto institucional, paquete de referencia y disponibilidad de flota por juego', async () => {
    const s = await solicitud(`Escuela Editor ${randomUUID().slice(0, 8)}`);
    const res = await ctx.request.get(`/api/v1/admin/cotizaciones/${s.cotizacionId}`).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      numero: s.numero,
      estado: 'requested',
      ciclo: 'annual',
      jornadas: 2,
      precio: null,
      valida_hasta: null,
      notas: null,
      tiene_pdf: false,
      institucion: {
        tipo_gestion: 'estatal',
        niveles: ['Primaria'],
        domicilio: 'San Martín 450, La Plata, Buenos Aires, CP 1900',
      },
      encargado: { nombre: 'Elena Encargada', email: s.email },
      paquete_base: { id: paquete, precio_mensual_orientativo: 45000, precio_anual_orientativo: 480000, jornadas_incluidas: 2 },
    });
    const porTitulo = Object.fromEntries(res.body.items.map((i: { titulo: string }) => [i.titulo, i]));
    // Fracciones: pide 5, hay 3 en depósito intactas (las dañadas no cuentan) → faltan 2 (A2).
    expect(porTitulo['Fracciones en juego']).toMatchObject({ cantidad: 5, disponibles_deposito: 3, stock_minorista: 12, activo: true });
    expect(porTitulo['Geometría viva']).toMatchObject({ cantidad: 1, disponibles_deposito: 4, stock_minorista: 0 });
  });

  it('RN-33.3: consultar el editor no reserva ni mueve flota', async () => {
    const s = await solicitud(`Escuela Flota ${randomUUID().slice(0, 8)}`);
    await ctx.request.get(`/api/v1/admin/cotizaciones/${s.cotizacionId}`).set(bearer(admin));
    const r = await ctx.pg.query(`SELECT 1 FROM physical_copies WHERE product_id = $1 AND location_status <> 'warehouse'`, [juegoA]);
    expect(r.rows).toHaveLength(0);
  });

  it('inexistente o id mal formado → 404; un no admin → 403', async () => {
    expect((await ctx.request.get(`/api/v1/admin/cotizaciones/${randomUUID()}`).set(bearer(admin))).status).toBe(404);
    expect((await ctx.request.get('/api/v1/admin/cotizaciones/no-es-uuid').set(bearer(admin))).status).toBe(404);
    const s = await solicitud(`Escuela Ajena ${randomUUID().slice(0, 8)}`);
    expect((await ctx.request.get(`/api/v1/admin/cotizaciones/${s.cotizacionId}`).set(bearer((await cuenta()).token))).status).toBe(403);
  });
});

/** Fecha de hoy en Argentina ± días (YYYY-MM-DD), como la calcula la API. */
async function dia(delta = 0): Promise<string> {
  const r = await ctx.pg.query<{ d: string }>(
    `SELECT to_char((now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + $1::int, 'YYYY-MM-DD') AS d`,
    [delta],
  );
  return r.rows[0]!.d;
}

const emitir = (id: string, body: Record<string, unknown>, token = admin) =>
  ctx.request.post(`/api/v1/admin/cotizaciones/${id}/emision`).set(bearer(token)).send(body);

/** Presupuesto válido: cambia la cantidad de A, quita B y agrega C (todo dentro de la flota disponible). */
async function cuerpo(extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  return {
    ciclo: 'monthly',
    jornadas: 3,
    precio: 52500.5,
    valida_hasta: await dia(30),
    notas: 'Incluye 10% de descuento por ciclo lectivo completo.',
    items: [
      { producto_id: juegoA, cantidad: 3 },
      { producto_id: juegoC, cantidad: 2 },
    ],
    ...extra,
  };
}

const estado = async (id: string) =>
  (
    await ctx.pg.query<{ status: string; pdf_url: string | null; custom_price: string | null }>(
      `SELECT status, pdf_url, custom_price FROM b2b_quotes WHERE id = $1`,
      [id],
    )
  ).rows[0]!;

describe('CU-33 · emitir el presupuesto formal (pasos 7–12)', () => {
  it('pasa a sent con precio, vigencia, notas y PDF privado; sincroniza ítems, audita y avisa al Encargado', async () => {
    const s = await solicitud(`Escuela Emite ${randomUUID().slice(0, 8)}`);
    const body = await cuerpo();
    const res = await emitir(s.cotizacionId, body);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ numero: s.numero, institucion: expect.stringContaining('Escuela Emite'), valida_hasta: body['valida_hasta'], revision: false });

    const q = await ctx.pg.query<{
      status: string; billing_cycle: string; custom_workshops_qty: number; custom_price: string; valid_until: string; admin_notes: string; pdf_url: string;
    }>(
      `SELECT status, billing_cycle, custom_workshops_qty, custom_price, to_char(valid_until, 'YYYY-MM-DD') AS valid_until, admin_notes, pdf_url
         FROM b2b_quotes WHERE id = $1`,
      [s.cotizacionId],
    );
    expect(q.rows[0]).toMatchObject({
      status: 'sent',
      billing_cycle: 'monthly',
      custom_workshops_qty: 3,
      custom_price: '52500.50',
      valid_until: body['valida_hasta'],
      admin_notes: 'Incluye 10% de descuento por ciclo lectivo completo.',
    });
    // RNF-02: se guarda la RUTA dentro del bucket privado, no una URL pública.
    const ruta = q.rows[0]!.pdf_url;
    expect(ruta).toMatch(new RegExp(`^[0-9a-f-]{36}/${s.cotizacionId}/presupuesto-${s.numero}-\\d+\\.pdf$`));
    expect(ctx.storageMock.get(`presupuestos/${ruta}`)!.subarray(0, 5).toString()).toBe('%PDF-');

    const items = await ctx.pg.query<{ product_id: string; quantity: number }>(
      `SELECT product_id, quantity FROM b2b_quote_items WHERE quote_id = $1 ORDER BY quantity`,
      [s.cotizacionId],
    );
    expect(items.rows).toEqual([
      { product_id: juegoC, quantity: 2 },
      { product_id: juegoA, quantity: 3 },
    ]);

    const audit = await ctx.pg.query<{ module: string; new_values: Record<string, unknown> }>(
      `SELECT module, new_values FROM audit_log WHERE action = 'b2b_quote_sent' AND entity_id = $1`,
      [s.cotizacionId],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]!.module).toBe('backoffice');
    expect(audit.rows[0]!.new_values).toMatchObject({ importe: 52500.5, vigencia: body['valida_hasta'], ejemplares: 5 });

    const aviso = await ctx.pg.query(
      `SELECT 1 FROM notifications n JOIN users u ON u.id = n.recipient_user_id
        WHERE u.email = $1 AND n.type = 'presupuesto_emitido' AND n.related_entity_id = $2`,
      [s.email, s.cotizacionId],
    );
    expect(aviso.rows).toHaveLength(1);
    const correo = await ctx.pg.query<{ subject: string }>(
      `SELECT subject FROM outbox_emails WHERE template = 'presupuesto_emitido' AND recipient = $1`,
      [s.email],
    );
    expect(correo.rows[0]!.subject).toBe(`Tu presupuesto formal #${s.numero} de Acalud`);

    // RN-33.3: emitir no reserva ni mueve flota.
    const movidas = await ctx.pg.query(`SELECT 1 FROM physical_copies WHERE location_status <> 'warehouse'`);
    expect(movidas.rows).toHaveLength(0);
  });

  it('A2: si la flota no alcanza advierte sin emitir; con confirmación, emite', async () => {
    const s = await solicitud(`Escuela Faltante ${randomUUID().slice(0, 8)}`);
    const body = await cuerpo({ items: [{ producto_id: juegoA, cantidad: 5 }] }); // hay 3 intactas en depósito
    const aviso = await emitir(s.cotizacionId, body);
    expect(aviso.status).toBe(409);
    expect(aviso.body.type).toBe('urn:acalud:problema:flota-insuficiente');
    expect(aviso.body.detail).toBe('Faltan 2 ejemplares en depósito de Fracciones en juego para cubrir este presupuesto.');
    expect((await estado(s.cotizacionId)).status).toBe('requested');

    const confirmada = await emitir(s.cotizacionId, { ...body, confirmar_flota_insuficiente: true });
    expect(confirmada.status).toBe(200);
    expect((await estado(s.cotizacionId)).status).toBe('sent');
  });

  it('A3: re-emitir un presupuesto enviado genera otra versión del PDF, audita la revisión y avisa', async () => {
    const s = await solicitud(`Escuela Revisa ${randomUUID().slice(0, 8)}`);
    expect((await emitir(s.cotizacionId, await cuerpo())).status).toBe(200);
    const primera = (await estado(s.cotizacionId)).pdf_url;

    const res = await emitir(s.cotizacionId, await cuerpo({ precio: 48000 }));
    expect(res.status).toBe(200);
    expect(res.body.revision).toBe(true);
    const despues = await estado(s.cotizacionId);
    expect(despues).toMatchObject({ status: 'sent', custom_price: '48000.00' });
    expect(despues.pdf_url).not.toBe(primera);
    const audit = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'b2b_quote_revised' AND entity_id = $1`, [s.cotizacionId]);
    expect(audit.rows).toHaveLength(1);
    const correo = await ctx.pg.query(`SELECT 1 FROM outbox_emails WHERE template = 'presupuesto_emitido' AND recipient = $1`, [s.email]);
    expect(correo.rows).toHaveLength(2);
  });

  it('A5 / RN-33.4: aprobada, rechazada o vencida no se edita (409) y queda intacta', async () => {
    for (const cerrado of ['approved', 'rejected', 'expired']) {
      const s = await solicitud(`Escuela Cerrada ${randomUUID().slice(0, 8)}`);
      await ctx.pg.query(
        `UPDATE b2b_quotes SET status = $2, custom_price = 1, valid_until = current_date, pdf_url = 'x/y.pdf' WHERE id = $1`,
        [s.cotizacionId, cerrado],
      );
      const res = await emitir(s.cotizacionId, await cuerpo());
      expect(res.status, cerrado).toBe(409);
      expect(res.body.type).toBe('urn:acalud:problema:cotizacion-no-editable');
      expect(await estado(s.cotizacionId)).toMatchObject({ status: cerrado, custom_price: '1.00' });
    }
  });

  it('A6: vigencia pasada, precio inválido, sin juegos, juego repetido o inactivo → 422 sin cambios', async () => {
    const s = await solicitud(`Escuela Invalida ${randomUUID().slice(0, 8)}`);
    const casos: Record<string, unknown>[] = [
      { valida_hasta: await dia(-1) },
      { precio: -1 },
      { precio: 10.005 },
      { precio: undefined },
      { valida_hasta: undefined },
      { jornadas: -1 },
      { items: [] },
      { items: [{ producto_id: juegoA, cantidad: 1 }, { producto_id: juegoA, cantidad: 2 }] },
      { items: [{ producto_id: juegoInactivo, cantidad: 1 }] },
    ];
    for (const extra of casos) {
      const res = await emitir(s.cotizacionId, await cuerpo(extra));
      expect(res.status, JSON.stringify(extra)).toBe(422);
    }
    const inactivo = await emitir(s.cotizacionId, await cuerpo({ items: [{ producto_id: juegoInactivo, cantidad: 1 }] }));
    expect(inactivo.body.detail).toContain('Descontinuado');
    // Vigencia = hoy es válida (igual o posterior a la fecha actual).
    expect((await emitir(s.cotizacionId, await cuerpo({ valida_hasta: await dia(0) }))).status).toBe(200);
  });

  it('A7: si falla el almacenamiento del PDF, 503 con el mensaje del CU y la cotización sigue como estaba', async () => {
    const s = await solicitud(`Escuela Falla ${randomUUID().slice(0, 8)}`);
    ctx.fallarSubidas(true);
    try {
      const res = await emitir(s.cotizacionId, await cuerpo());
      expect(res.status).toBe(503);
      expect(res.body.detail).toBe('No pudimos generar el PDF del presupuesto en este momento. Intentá nuevamente');
    } finally {
      ctx.fallarSubidas(false);
    }
    expect(await estado(s.cotizacionId)).toEqual({ status: 'requested', pdf_url: null, custom_price: null });
    const audit = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE entity_id = $1 AND module = 'backoffice'`, [s.cotizacionId]);
    expect(audit.rows).toHaveLength(0);
    const items = await ctx.pg.query(`SELECT 1 FROM b2b_quote_items WHERE quote_id = $1`, [s.cotizacionId]);
    expect(items.rows).toHaveLength(2); // los de la solicitud original, sin sincronizar
  });

  it('RN-33.1: la base rechaza una cotización sent sin PDF', async () => {
    const s = await solicitud(`Escuela Check ${randomUUID().slice(0, 8)}`);
    await expect(
      ctx.pg.query(`UPDATE b2b_quotes SET status = 'sent', custom_price = 1, valid_until = current_date WHERE id = $1`, [s.cotizacionId]),
    ).rejects.toThrow(/ck_quote_sent_has_price/);
  });

  it('A1: un usuario sin rol admin no puede emitir', async () => {
    const s = await solicitud(`Escuela NoAdmin ${randomUUID().slice(0, 8)}`);
    expect((await emitir(s.cotizacionId, await cuerpo(), (await cuenta()).token)).status).toBe(403);
    expect((await estado(s.cotizacionId)).status).toBe('requested');
  });
});

describe('CU-33 · previsualizar el PDF (paso 6)', () => {
  it('devuelve el PDF borrador sin guardar nada ni cambiar el estado', async () => {
    const s = await solicitud(`Escuela Previa ${randomUUID().slice(0, 8)}`);
    const archivos = ctx.storageMock.size;
    const res = await ctx.request
      .post(`/api/v1/admin/cotizaciones/${s.cotizacionId}/previsualizacion`)
      .set(bearer(admin))
      .send(await cuerpo({ items: [{ producto_id: juegoA, cantidad: 50 }] })) // A2 no frena la vista previa
      .buffer(true)
      .parse((r, cb) => {
        const partes: Buffer[] = [];
        r.on('data', (c: Buffer) => partes.push(c));
        r.on('end', () => cb(null, Buffer.concat(partes)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect(ctx.storageMock.size).toBe(archivos);
    expect(await estado(s.cotizacionId)).toEqual({ status: 'requested', pdf_url: null, custom_price: null });
  });
});

describe('CU-33 · A4 rechazar una solicitud', () => {
  const rechazar = (id: string, body: Record<string, unknown>, token = admin) =>
    ctx.request.post(`/api/v1/admin/cotizaciones/${id}/rechazo`).set(bearer(token)).send(body);

  it('requested → rejected con el motivo, audita y avisa al Encargado', async () => {
    const s = await solicitud(`Escuela Rechazo ${randomUUID().slice(0, 8)}`);
    const res = await rechazar(s.cotizacionId, { motivo: '  Fuera de la zona de cobertura logística  ' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ numero: s.numero });
    const q = await ctx.pg.query<{ status: string; admin_notes: string }>(`SELECT status, admin_notes FROM b2b_quotes WHERE id = $1`, [s.cotizacionId]);
    expect(q.rows[0]).toEqual({ status: 'rejected', admin_notes: 'Fuera de la zona de cobertura logística' });
    const audit = await ctx.pg.query<{ module: string }>(
      `SELECT module FROM audit_log WHERE action = 'b2b_quote_rejected_by_admin' AND entity_id = $1`,
      [s.cotizacionId],
    );
    expect(audit.rows).toEqual([{ module: 'backoffice' }]);
    const correo = await ctx.pg.query<{ subject: string }>(`SELECT subject FROM outbox_emails WHERE template = 'cotizacion_rechazada' AND recipient = $1`, [s.email]);
    expect(correo.rows[0]!.subject).toBe(`Sobre tu solicitud de cotización #${s.numero}`);
    const aviso = await ctx.pg.query(
      `SELECT 1 FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE u.email = $1 AND n.type = 'cotizacion_rechazada'`,
      [s.email],
    );
    expect(aviso.rows).toHaveLength(1);
  });

  it('motivo obligatorio (422) y solo desde requested (409)', async () => {
    const s = await solicitud(`Escuela RechazoInv ${randomUUID().slice(0, 8)}`);
    expect((await rechazar(s.cotizacionId, {})).status).toBe(422);
    expect((await rechazar(s.cotizacionId, { motivo: '   ' })).status).toBe(422);
    expect((await emitir(s.cotizacionId, await cuerpo())).status).toBe(200);
    expect((await rechazar(s.cotizacionId, { motivo: 'Tarde' })).status).toBe(409);
    expect((await estado(s.cotizacionId)).status).toBe('sent');
    expect((await rechazar(randomUUID(), { motivo: 'x' })).status).toBe(404);
    expect((await rechazar(s.cotizacionId, { motivo: 'x' }, (await cuenta()).token)).status).toBe(403);
  });
});

describe('CU-33 · A5 duplicar una cotización vencida', () => {
  const duplicar = (id: string) => ctx.request.post(`/api/v1/admin/cotizaciones/${id}/duplicado`).set(bearer(admin));

  it('crea una solicitud nueva con la misma composición; la vencida no cambia', async () => {
    const s = await solicitud(`Escuela Vencida ${randomUUID().slice(0, 8)}`);
    expect((await emitir(s.cotizacionId, await cuerpo())).status).toBe(200);
    await ctx.pg.query(`UPDATE b2b_quotes SET status = 'expired' WHERE id = $1`, [s.cotizacionId]);

    const res = await duplicar(s.cotizacionId);
    expect(res.status).toBe(201);
    expect(res.body.numero).toBeGreaterThan(s.numero);
    const nueva = await ctx.pg.query<{ status: string; custom_price: string | null; valid_until: string | null; pdf_url: string | null; billing_cycle: string; custom_workshops_qty: number }>(
      `SELECT status, custom_price, valid_until, pdf_url, billing_cycle, custom_workshops_qty FROM b2b_quotes WHERE id = $1`,
      [res.body.cotizacion_id],
    );
    expect(nueva.rows[0]).toEqual({ status: 'requested', custom_price: null, valid_until: null, pdf_url: null, billing_cycle: 'monthly', custom_workshops_qty: 3 });
    const items = await ctx.pg.query<{ product_id: string; quantity: number }>(
      `SELECT product_id, quantity FROM b2b_quote_items WHERE quote_id = $1 ORDER BY quantity`,
      [res.body.cotizacion_id],
    );
    expect(items.rows).toEqual([
      { product_id: juegoC, quantity: 2 },
      { product_id: juegoA, quantity: 3 },
    ]);
    expect((await estado(s.cotizacionId)).status).toBe('expired');
    const audit = await ctx.pg.query(`SELECT 1 FROM audit_log WHERE action = 'b2b_quote_duplicated' AND entity_id = $1`, [res.body.cotizacion_id]);
    expect(audit.rows).toHaveLength(1);
  });

  it('solo vencidas (409)', async () => {
    const s = await solicitud(`Escuela NoVencida ${randomUUID().slice(0, 8)}`);
    expect((await duplicar(s.cotizacionId)).status).toBe(409);
  });
});

describe('CU-33 · RNF-02 descarga del PDF (admin y encargados de la escuela)', () => {
  it('admin y Encargado reciben un enlace firmado de vida corta; antes de emitir, 404', async () => {
    const encargado = await cuenta();
    const inst = await ctx.request
      .post('/api/v1/instituciones')
      .set(bearer(encargado.token))
      .send(cuerpoInstitucion({ nombre_legal: `Escuela Pdf ${randomUUID().slice(0, 8)}` }));
    const institucionId = inst.body.institucion_id as string;
    const cot = await ctx.request
      .post(`/api/v1/instituciones/${institucionId}/cotizaciones`)
      .set(bearer(encargado.token))
      .send({ paquete_id: null, ciclo: 'annual', jornadas: 0, items: [{ producto_id: juegoA, cantidad: 1 }] });
    const id = cot.body.cotizacion_id as string;
    const delEncargado = () => ctx.request.get(`/api/v1/instituciones/${institucionId}/cotizaciones/${id}/pdf`).set(bearer(encargado.token));

    expect((await ctx.request.get(`/api/v1/admin/cotizaciones/${id}/pdf`).set(bearer(admin))).status).toBe(404);
    expect((await delEncargado()).status).toBe(404);

    expect((await emitir(id, await cuerpo())).status).toBe(200);
    const ruta = (await estado(id)).pdf_url!;
    const a = await ctx.request.get(`/api/v1/admin/cotizaciones/${id}/pdf`).set(bearer(admin));
    expect(a.status).toBe(200);
    expect(a.body).toEqual({ url: `https://mock-storage.com/presupuestos/${ruta}?token=mock&exp=300`, numero: cot.body.numero, expira_en_segundos: 300 });
    const e = await delEncargado();
    expect(e.status).toBe(200);
    expect(e.body.url).toContain(`/presupuestos/${ruta}`);

    // Docente de la misma escuela → 403; ajeno → 404; cotización de otra escuela con la ruta propia → 404.
    const docente = await cuenta();
    const idDocente = (await ctx.pg.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [docente.email])).rows[0]!.id;
    await ctx.pg.query(
      `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at) VALUES ($1, $2, $3, 'docente', 'active', now())`,
      [institucionId, idDocente, docente.email],
    );
    const comoDocente = await ctx.request.get(`/api/v1/instituciones/${institucionId}/cotizaciones/${id}/pdf`).set(bearer(docente.token));
    expect(comoDocente.status).toBe(403);
    expect(comoDocente.body.detail).toBe('Solo el Encargado Institucional puede descargar el presupuesto.');
    expect((await ctx.request.get(`/api/v1/instituciones/${institucionId}/cotizaciones/${id}/pdf`).set(bearer((await cuenta()).token))).status).toBe(404);
    const otra = await solicitud(`Escuela Otra ${randomUUID().slice(0, 8)}`);
    expect((await ctx.request.get(`/api/v1/instituciones/${institucionId}/cotizaciones/${otra.cotizacionId}/pdf`).set(bearer(encargado.token))).status).toBe(404);
  });
});
