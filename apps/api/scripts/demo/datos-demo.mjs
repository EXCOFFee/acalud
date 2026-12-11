// V120 · Datos de demostración de Acalud: un set realista que recorre los estados de los CU.
//
// Todo lo que crea este módulo lleva una marca para poder borrarlo después:
//   - usuarios e instituciones con correo @demo.acalud.test (dominio reservado, RFC 6761: V119 no les manda correos);
//   - juegos con SKU DEMO-…, editoriales con slug demo-…, paquetes de ludoteca con nombre «(Demo) …».
// Las habilidades blandas son taxonomía compartida: se agregan si faltan y la limpieza no las toca.
//
// Escribe SQL directo dentro de la transacción que abre quien lo llama: los CHECK y los triggers de la base
// (nivel B2B, préstamo de un ejemplar disponible, comprobante de pago, etc.) siguen validando cada fila.
// No escribe en las tablas append-only (audit_log, stock_movements, outbox_emails), así la limpieza puede
// deshacer todo.

export const DOMINIO = 'demo.acalud.test';
const correo = (local) => `${local}@${DOMINIO}`;

/** Cuentas que crea el seed; el archivo de salida las lista con su uso sugerido. */
export const CUENTAS = [
  { clave: 'admin', email: correo('admin'), nombre: 'Administración Acalud (demo)', rol: 'admin', uso: 'Backoffice: CU-30 a CU-36 (catálogo, compras mayoristas, órdenes, presupuestos, suscripciones, reseñas, métricas).' },
  { clave: 'encCaba', email: correo('encargada.caba'), nombre: 'Laura Fernández', uso: 'Encargada de la Escuela N.º 12 (CABA), suscripción activa: CU-19 a CU-24, CU-25, CU-28, CU-29 y CU-37.' },
  { clave: 'docCaba1', email: correo('docente.caba1'), nombre: 'Martín Gómez', uso: 'Docente de la Escuela N.º 12 con sesiones cargadas: CU-26 y CU-27.' },
  { clave: 'docCaba2', email: correo('docente.caba2'), nombre: 'Sofía Ruiz', uso: 'Docente de la Escuela N.º 12 con un préstamo vigente: CU-23, CU-26 y CU-27.' },
  { clave: 'encCba', email: correo('encargado.cordoba'), nombre: 'Diego Paz', uso: 'Encargado del Instituto Los Algarrobos (Córdoba): suscripción pendiente de pago, con un comprobante rechazado y otro en revisión (CU-18, CU-37).' },
  { clave: 'docCba', email: correo('docente.cordoba'), nombre: 'Valeria Sosa', uso: 'Docente del Instituto Los Algarrobos (ludoteca todavía sin activar).' },
  { clave: 'encRos', email: correo('encargada.rosario'), nombre: 'Carla Medina', uso: 'Encargada del Jardín N.º 45 (Rosario): cotización solicitada, lista para que el admin emita el presupuesto (CU-17, CU-33).' },
  { clave: 'encMza', email: correo('encargado.mendoza'), nombre: 'Pablo Ortiz', uso: 'Encargado de la Escuela Técnica N.º 3 (Mendoza): presupuesto enviado para aprobar (CU-18) y una suscripción anterior cerrada.' },
  { clave: 'comp1', email: correo('compradora1'), nombre: 'Ana López', uso: 'Compradora B2C con historial de órdenes en varios estados, favoritos y reseñas: CU-09, CU-13, CU-14, CU-15.' },
  { clave: 'comp2', email: correo('comprador2'), nombre: 'Juan Pérez', uso: 'Comprador B2C con una orden entregada y una reseña reportada.' },
  { clave: 'comp3', email: correo('compradora3'), nombre: 'Lucía Romero', uso: 'Compradora B2C con carrito armado (descuento por volumen): CU-10 a CU-12.' },
];

const DIA = 86_400_000;
const fecha = (hoy, dias) => new Date(hoy.getTime() + dias * DIA);
const dia = (hoy, dias) => fecha(hoy, dias).toISOString().slice(0, 10);

/** CUIT válido (módulo 11 de ARCA) a partir de un prefijo de 2 dígitos y 8 dígitos de cuerpo. */
export function cuit(prefijo, cuerpo) {
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  for (let c = cuerpo; ; c++) {
    const base = `${prefijo}${String(c).padStart(8, '0')}`;
    const suma = [...base].reduce((acc, d, i) => acc + Number(d) * pesos[i], 0);
    const resto = 11 - (suma % 11);
    if (resto === 10) continue;
    return `${base}${resto === 11 ? 0 : resto}`;
  }
}

/** ¿Ya hay datos demo cargados? (Los juegos que la limpieza solo pudo desactivar no cuentan.) */
export async function hayDemo(db) {
  const r = await db.query(
    `SELECT (SELECT count(*) FROM users WHERE email LIKE $1)
          + (SELECT count(*) FROM institutions WHERE email LIKE $1)
          + (SELECT count(*) FROM products WHERE sku LIKE 'DEMO-%' AND is_active) AS n`,
    [`%@${DOMINIO}`],
  );
  return Number(r.rows[0].n) > 0;
}

/**
 * Carga el set completo. `hashContrasena` ya viene hasheada (argon2id): este módulo nunca ve la contraseña.
 * Devuelve los conteos por tabla.
 */
export async function sembrarDemo(db, { hashContrasena, hoy = new Date() }) {
  const uno = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  const conteo = {};
  const suma = (tabla, n = 1) => (conteo[tabla] = (conteo[tabla] ?? 0) + n);

  // ── Taxonomía existente ────────────────────────────────────────────────────────────────────────────
  const niveles = Object.fromEntries((await db.query(`SELECT name, id FROM levels`)).rows.map((r) => [r.name, r.id]));
  const materias = Object.fromEntries((await db.query(`SELECT name, id FROM subjects`)).rows.map((r) => [r.name, r.id]));
  for (const n of ['Inicial', 'Primaria', 'Secundaria']) if (!niveles[n]) throw new Error(`Falta el nivel «${n}» (¿migraciones al día?).`);
  const materia = (n) => materias[n] ?? Object.values(materias)[0];

  const HABILIDADES = [
    ['Cooperación', 'Trabajar con otros para alcanzar un objetivo común.'],
    ['Comunicación', 'Expresar ideas y escuchar las de los demás.'],
    ['Pensamiento lógico', 'Razonar, anticipar jugadas y resolver problemas.'],
    ['Creatividad', 'Proponer soluciones e ideas nuevas.'],
    ['Tolerancia a la frustración', 'Aceptar perder y volver a intentar.'],
    ['Toma de decisiones', 'Elegir entre alternativas con información incompleta.'],
  ];
  for (const [nombre, desc] of HABILIDADES) {
    await db.query(`INSERT INTO soft_skills (name, description) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING`, [nombre, desc]);
  }
  const habilidades = Object.fromEntries((await db.query(`SELECT name, id FROM soft_skills`)).rows.map((r) => [r.name, r.id]));

  // ── Usuarios (identidad) ───────────────────────────────────────────────────────────────────────────
  const DIRECCIONES = {
    comp1: ['Av. Corrientes', '3456', 'Ciudad Autónoma de Buenos Aires', 'CABA', 'C1194'],
    comp2: ['Bv. Oroño', '1280', 'Rosario', 'Santa Fe', 'S2000'],
    comp3: ['Calle 7', '845', 'La Plata', 'Buenos Aires', 'B1900'],
  };
  const u = {};
  for (const c of CUENTAS) {
    const d = DIRECCIONES[c.clave] ?? [null, null, null, null, null];
    u[c.clave] = (
      await uno(
        `INSERT INTO users (email, password_hash, full_name, role, email_verified, street, number, city, province, postal_code, created_at)
         VALUES ($1, $2, $3, $4, true, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [c.email, hashContrasena, c.nombre, c.rol ?? 'buyer', ...d, fecha(hoy, -120)],
      )
    ).id;
    suma('users');
  }

  // CU-05: perfiles pedagógicos (docentes y compradores que son docentes).
  const perfiles = [
    ['docCaba1', ['Primaria'], ['Matemática', 'Ciencias Naturales']],
    ['docCaba2', ['Primaria'], ['Lengua', 'Arte']],
    ['docCba', ['Secundaria'], ['Ciencias Sociales']],
    ['comp1', ['Primaria', 'Inicial'], ['Matemática', 'Lengua']],
    ['comp3', ['Secundaria'], ['Programación']],
  ];
  for (const [clave, nivs, mats] of perfiles) {
    await db.query(`INSERT INTO teacher_profiles (user_id, notify_offers) VALUES ($1, true)`, [u[clave]]);
    for (const n of nivs) await db.query(`INSERT INTO teacher_profile_levels (teacher_user_id, level_id) VALUES ($1, $2)`, [u[clave], niveles[n]]);
    for (const m of mats) await db.query(`INSERT INTO teacher_profile_subjects (teacher_user_id, subject_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [u[clave], materia(m)]);
    suma('teacher_profiles');
  }

  // ── Editoriales y catálogo (CU-07, CU-08, CU-30) ───────────────────────────────────────────────────
  const EDITORIALES = [
    { slug: 'demo-ludica-del-sur', nombre: 'Editorial Lúdica del Sur (demo)', propia: false, margen: 35, desc: 'Juegos de mesa pensados para el aula, hechos en Buenos Aires.' },
    { slug: 'demo-juegos-de-la-pampa', nombre: 'Juegos de la Pampa (demo)', propia: false, margen: 30, desc: 'Juegos cooperativos con temática de las regiones argentinas.' },
    { slug: 'demo-acalud-ediciones', nombre: 'Acalud Ediciones (demo)', propia: true, margen: null, desc: 'Línea propia de Acalud, con guía docente incluida.' },
  ];
  const ed = {};
  for (const e of EDITORIALES) {
    ed[e.slug] = (
      await uno(
        `INSERT INTO editorial_partners (name, slug, description, is_active, is_own_brand, category, contact_email, wholesale_margin_pct)
         VALUES ($1, $2, $3, true, $4, 'Juegos de mesa', $5, $6) RETURNING id`,
        [e.nombre, e.slug, e.desc, e.propia, correo(e.slug.replace('demo-', 'editorial.')), e.margen],
      )
    ).id;
    suma('editorial_partners');
  }

  const JUEGOS = [
    { sku: 'DEMO-FRAC', nombre: 'Fracciones en Juego', ed: 'demo-acalud-ediciones', precio: 24500, stock: 32, niv: ['Primaria'], mat: ['Matemática'], hab: ['Pensamiento lógico', 'Cooperación'], edad: [8, 12], jug: [2, 6], dur: 40, mayorista: [5, 10] },
    { sku: 'DEMO-PALA', nombre: 'Palabras Encadenadas', ed: 'demo-ludica-del-sur', precio: 18900, stock: 25, niv: ['Primaria'], mat: ['Lengua'], hab: ['Comunicación', 'Creatividad'], edad: [7, 11], jug: [3, 8], dur: 30 },
    { sku: 'DEMO-ECOS', nombre: 'Ecosistemas Argentinos', ed: 'demo-juegos-de-la-pampa', precio: 31200, stock: 18, niv: ['Primaria', 'Secundaria'], mat: ['Ciencias Naturales'], hab: ['Cooperación', 'Toma de decisiones'], edad: [10, 15], jug: [2, 5], dur: 50 },
    { sku: 'DEMO-MAPA', nombre: 'Mapa Vivo de la Argentina', ed: 'demo-juegos-de-la-pampa', precio: 27800, stock: 20, niv: ['Primaria'], mat: ['Ciencias Sociales'], hab: ['Comunicación', 'Toma de decisiones'], edad: [9, 13], jug: [2, 6], dur: 45 },
    { sku: 'DEMO-ROBO', nombre: 'Robotitos: Programá sin Pantallas', ed: 'demo-acalud-ediciones', precio: 42000, stock: 15, niv: ['Primaria', 'Secundaria'], mat: ['Programación'], hab: ['Pensamiento lógico', 'Tolerancia a la frustración'], edad: [8, 14], jug: [1, 4], dur: 35, mayorista: [4, 12] },
    { sku: 'DEMO-COLO', nombre: 'Colores y Formas', ed: 'demo-ludica-del-sur', precio: 16500, stock: 40, niv: ['Inicial'], mat: ['Arte'], hab: ['Creatividad', 'Cooperación'], edad: [3, 5], jug: [2, 4], dur: 20 },
    { sku: 'DEMO-RITM', nombre: 'Ritmos del Mundo', ed: 'demo-ludica-del-sur', precio: 22300, stock: 12, niv: ['Inicial', 'Primaria'], mat: ['Música'], hab: ['Comunicación', 'Cooperación'], edad: [4, 9], jug: [2, 10], dur: 25 },
    { sku: 'DEMO-WORD', nombre: 'Word Quest', ed: 'demo-ludica-del-sur', precio: 26700, stock: 22, niv: ['Secundaria'], mat: ['Inglés'], hab: ['Comunicación', 'Tolerancia a la frustración'], edad: [12, 17], jug: [2, 6], dur: 40 },
    { sku: 'DEMO-HIST', nombre: 'Línea de Tiempo: 1810-1816', ed: 'demo-juegos-de-la-pampa', precio: 29900, stock: 16, niv: ['Secundaria'], mat: ['Ciencias Sociales'], hab: ['Pensamiento lógico', 'Comunicación'], edad: [12, 17], jug: [2, 5], dur: 55 },
    { sku: 'DEMO-GEOM', nombre: 'Geometría Constructora', ed: 'demo-acalud-ediciones', precio: 34500, stock: 14, niv: ['Secundaria'], mat: ['Matemática'], hab: ['Creatividad', 'Pensamiento lógico'], edad: [12, 16], jug: [1, 4], dur: 45, mayorista: [3, 8] },
    { sku: 'DEMO-MOVI', nombre: 'Postas en Movimiento', ed: 'demo-juegos-de-la-pampa', precio: 19800, stock: 0, niv: ['Inicial', 'Primaria'], mat: ['Educación Física'], hab: ['Cooperación', 'Tolerancia a la frustración'], edad: [5, 10], jug: [4, 20], dur: 30 },
    { sku: 'DEMO-QUIM', nombre: 'Laboratorio de Mezclas', ed: 'demo-ludica-del-sur', precio: 38600, stock: 9, niv: ['Secundaria'], mat: ['Ciencias Naturales'], hab: ['Toma de decisiones', 'Pensamiento lógico'], edad: [13, 17], jug: [2, 4], dur: 50, activo: false },
  ];
  const p = {};
  for (const j of JUEGOS) {
    const [umbral, desc] = j.mayorista ?? [null, null];
    const propia = EDITORIALES.find((e) => e.slug === j.ed).propia;
    p[j.sku] = (
      await uno(
        `INSERT INTO products (name, sku, description, pedagogical_summary, price, stock, is_active, is_own_brand, editorial_partner_id,
                               wholesale_threshold, wholesale_discount_percent, weight_grams, length_cm, width_cm, height_cm,
                               min_age, max_age, min_players, max_players, duration_minutes, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 900, 30, 22, 7, $12, $13, $14, $15, $16, $17) RETURNING id`,
        [
          j.nombre,
          j.sku,
          `${j.nombre}: juego de mesa para trabajar ${j.mat.join(' y ').toLowerCase()} en el aula, con guía para el docente.`,
          `Propone ${j.hab.join(' y ').toLowerCase()} a partir de consignas cortas. Pensado para ${j.niv.join(' y ').toLowerCase()}.`,
          j.precio,
          j.stock,
          j.activo ?? true,
          propia,
          ed[j.ed],
          umbral,
          desc,
          j.edad[0],
          j.edad[1],
          j.jug[0],
          j.jug[1],
          j.dur,
          fecha(hoy, -150),
        ],
      )
    ).id;
    for (const n of j.niv) await db.query(`INSERT INTO product_levels (product_id, level_id) VALUES ($1, $2)`, [p[j.sku], niveles[n]]);
    for (const m of j.mat) await db.query(`INSERT INTO product_subjects (product_id, subject_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [p[j.sku], materia(m)]);
    for (const h of j.hab) await db.query(`INSERT INTO product_soft_skills (product_id, soft_skill_id) VALUES ($1, $2)`, [p[j.sku], habilidades[h]]);
    suma('products');
  }
  const juego = Object.fromEntries(JUEGOS.map((j) => [j.sku, j]));

  // CU-31: compra mayorista recibida; parte va a venta minorista y parte a comodato (la flota de las ludotecas).
  const compra = await uno(
    `INSERT INTO supplier_purchases (editorial_partner_id, recorded_by_user_id, invoice_number, purchase_date, total_cost, status, notes, created_at)
     VALUES ($1, $2, 'A-0003-00001234', $3, 0, 'received', 'Compra de flota para comodato (datos demo).', $4) RETURNING id`,
    [ed['demo-acalud-ediciones'], u.admin, dia(hoy, -100), fecha(hoy, -100)],
  );
  const itemCompra = {};
  let totalCompra = 0;
  for (const [sku, total, comodato, costo] of [
    ['DEMO-FRAC', 12, 6, 11000],
    ['DEMO-ROBO', 8, 4, 21000],
    ['DEMO-GEOM', 6, 2, 16500],
  ]) {
    itemCompra[sku] = (
      await uno(
        // line_cost es una columna generada (qty_total × unit_cost).
        `INSERT INTO supplier_purchase_items (supplier_purchase_id, product_id, qty_total, qty_allocated_retail, qty_allocated_comodato, unit_cost)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [compra.id, p[sku], total, total - comodato, comodato, costo],
      )
    ).id;
    totalCompra += total * costo;
  }
  await db.query(`UPDATE supplier_purchases SET total_cost = $2 WHERE id = $1`, [compra.id, totalCompra]);
  suma('supplier_purchases');
  await db.query(
    `INSERT INTO supplier_purchases (editorial_partner_id, recorded_by_user_id, invoice_number, purchase_date, total_cost, status, notes)
     VALUES ($1, $2, 'B-0001-00000077', $3, 0, 'ordered', 'Pedido en camino (datos demo).')`,
    [ed['demo-ludica-del-sur'], u.admin, dia(hoy, -3)],
  );
  suma('supplier_purchases');

  // ── B2C: favoritos, carrito y órdenes en cada estado (CU-09 a CU-14, CU-32) ───────────────────────────
  for (const [clave, sku] of [['comp1', 'DEMO-FRAC'], ['comp1', 'DEMO-ECOS'], ['comp2', 'DEMO-ROBO'], ['comp3', 'DEMO-WORD']]) {
    await db.query(`INSERT INTO favorites (user_id, product_id) VALUES ($1, $2)`, [u[clave], p[sku]]);
    suma('favorites');
  }
  await db.query(`INSERT INTO favorites (user_id, editorial_partner_id) VALUES ($1, $2)`, [u.comp1, ed['demo-juegos-de-la-pampa']]);
  suma('favorites');
  const carrito = await uno(`INSERT INTO carts (user_id) VALUES ($1) RETURNING id`, [u.comp3]);
  await db.query(`INSERT INTO cart_items (cart_id, product_id, quantity) VALUES ($1, $2, 5), ($1, $3, 1)`, [carrito.id, p['DEMO-FRAC'], p['DEMO-WORD']]);
  suma('carts');

  const ORDENES = [
    { n: 'ACA-DEMO-0001', clave: 'comp1', estado: 'delivered', dias: -60, pago: 'mercado_pago', items: [['DEMO-FRAC', 1], ['DEMO-PALA', 1]], envio: 'home_delivery', tracking: 'CP123456789AR' },
    { n: 'ACA-DEMO-0002', clave: 'comp1', estado: 'shipped', dias: -6, pago: 'mercado_pago', items: [['DEMO-ECOS', 1]], envio: 'home_delivery', tracking: 'CP987654321AR' },
    { n: 'ACA-DEMO-0003', clave: 'comp1', estado: 'pending', dias: -1, pago: 'mercado_pago', items: [['DEMO-MAPA', 1]], envio: 'branch_pickup' },
    { n: 'ACA-DEMO-0004', clave: 'comp2', estado: 'delivered', dias: -45, pago: 'bank_transfer', items: [['DEMO-ROBO', 1]], envio: 'home_delivery', tracking: 'CP555444333AR' },
    { n: 'ACA-DEMO-0005', clave: 'comp2', estado: 'paid', dias: -2, pago: 'mercado_pago', items: [['DEMO-COLO', 2]], envio: 'acalud_pickup' },
    { n: 'ACA-DEMO-0006', clave: 'comp2', estado: 'cancelled', dias: -30, pago: 'bank_transfer', items: [['DEMO-HIST', 1]], envio: 'home_delivery' },
    { n: 'ACA-DEMO-0007', clave: 'comp3', estado: 'preparing', dias: -3, pago: 'mercado_pago', items: [['DEMO-GEOM', 3]], envio: 'home_delivery' },
    { n: 'ACA-DEMO-0008', clave: 'comp3', estado: 'under_review', dias: -1, pago: 'bank_transfer', items: [['DEMO-RITM', 1]], envio: 'home_delivery' },
  ];
  const orden = {};
  for (const o of ORDENES) {
    const d = DIRECCIONES[o.clave];
    const lineas = o.items.map(([sku, cant]) => {
      const j = juego[sku];
      const descuento = j.mayorista && cant >= j.mayorista[0] ? j.mayorista[1] : 0;
      return { sku, cant, precio: j.precio, descuento };
    });
    const subtotal = lineas.reduce((a, l) => a + l.precio * l.cant, 0);
    const descuentos = lineas.reduce((a, l) => a + Math.round((l.precio * l.cant * l.descuento) / 100), 0);
    const envio = o.envio === 'acalud_pickup' ? 0 : o.envio === 'branch_pickup' ? 4200 : 6900;
    const creada = fecha(hoy, o.dias);
    const domicilio = o.envio === 'home_delivery' ? d : [null, null, null, null, null];
    orden[o.n] = (
      await uno(
        `INSERT INTO orders (order_number, order_type, user_id, status, shipping_method, shipping_cost, shipping_quote_source, subtotal, discount_total, total_amount,
                             payment_method, tracking_code, shipping_street, shipping_number, shipping_city, shipping_province, shipping_postal_code,
                             billing_data, created_at, updated_at)
         VALUES ($1, 'b2c', $2, $3::order_status, $4::shipping_modality, $5, 'local_fallback', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, $17, $17)
         RETURNING id`,
        [o.n, u[o.clave], o.estado, o.envio, envio, subtotal, descuentos, subtotal - descuentos + envio, o.pago, o.tracking ?? null, ...domicilio,
         JSON.stringify({ condicion_iva: 'consumidor_final' }), creada],
      )
    ).id;
    for (const l of lineas) {
      await db.query(
        `INSERT INTO order_items (order_id, product_id, product_name_snapshot, quantity, unit_price, discount_applied) VALUES ($1, $2, $3, $4, $5, $6)`,
        [orden[o.n], p[l.sku], juego[l.sku].nombre, l.cant, l.precio, l.descuento],
      );
    }
    if (o.tracking) {
      const eventos =
        o.estado === 'delivered'
          ? [['Admitido', 'Centro de distribución CABA', 1], ['En camino', 'Planta de clasificación', 2], ['Entregado', d[2], 4]]
          : [['Admitido', 'Centro de distribución CABA', 1], ['En camino', 'Planta de clasificación', 2]];
      for (const [estado, lugar, mas] of eventos) {
        await db.query(
          `INSERT INTO order_tracking_events (order_id, status, location, description, event_date) VALUES ($1, $2, $3, $4, $5)`,
          [orden[o.n], estado, lugar, `${estado} (datos demo)`, fecha(creada, mas)],
        );
      }
    }
    suma('orders');
  }

  // ── B2B: paquetes, instituciones, plantel, cotizaciones y suscripciones (CU-16 a CU-21, CU-33, CU-34, CU-37) ──
  const PAQUETES = [
    { nombre: '(Demo) Ludoteca Primaria Esencial', nivel: 'Primaria', mes: 85000, anio: 918000, jornadas: 2, items: [['DEMO-FRAC', 2], ['DEMO-PALA', 2], ['DEMO-MAPA', 2], ['DEMO-ROBO', 2]] },
    { nombre: '(Demo) Ludoteca Secundaria Integral', nivel: 'Secundaria', mes: 98000, anio: 1058400, jornadas: 2, items: [['DEMO-GEOM', 2], ['DEMO-WORD', 2], ['DEMO-HIST', 2], ['DEMO-ECOS', 2]] },
    { nombre: '(Demo) Ludoteca Nivel Inicial', nivel: 'Inicial', mes: 62000, anio: 669600, jornadas: 1, items: [['DEMO-COLO', 3], ['DEMO-RITM', 3]] },
  ];
  const paquete = {};
  for (const k of PAQUETES) {
    paquete[k.nivel] = (
      await uno(
        `INSERT INTO ludoteca_packages (name, description, target_level_id, base_monthly_price, base_annual_price, included_workshops_qty, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, true) RETURNING id`,
        [k.nombre, `Paquete base de ${k.nivel.toLowerCase()} con ${k.items.length} títulos y ${k.jornadas} jornada(s) de capacitación.`, niveles[k.nivel], k.mes, k.anio, k.jornadas],
      )
    ).id;
    for (const [sku, cant] of k.items) await db.query(`INSERT INTO ludoteca_package_items (package_id, product_id, quantity) VALUES ($1, $2, $3)`, [paquete[k.nivel], p[sku], cant]);
    suma('ludoteca_packages');
  }

  const ESCUELAS = [
    { clave: 'caba', nombre: 'Escuela N.º 12 D.E. 7 «Juana Azurduy»', cuit: cuit('30', 71234560), email: correo('escuela12.caba'), nivel: 'Primaria', gestion: 'estatal', alumnos: 420, dir: ['Av. Rivadavia', '5120', 'Ciudad Autónoma de Buenos Aires', 'CABA', 'C1424'], enc: 'encCaba', docentes: ['docCaba1', 'docCaba2'] },
    { clave: 'cba', nombre: 'Instituto Secundario Los Algarrobos', cuit: cuit('30', 71555120), email: correo('losalgarrobos.cordoba'), nivel: 'Secundaria', gestion: 'privada', alumnos: 310, dir: ['Av. Colón', '1850', 'Córdoba', 'Córdoba', 'X5000'], enc: 'encCba', docentes: ['docCba'] },
    { clave: 'ros', nombre: 'Jardín de Infantes N.º 45 «Las Acacias»', cuit: cuit('30', 71888300), email: correo('jardin45.rosario'), nivel: 'Inicial', gestion: 'estatal', alumnos: 140, dir: ['Pellegrini', '2210', 'Rosario', 'Santa Fe', 'S2000'], enc: 'encRos', docentes: [] },
    { clave: 'mza', nombre: 'Escuela Técnica N.º 3 «Ing. Pedro Molina»', cuit: cuit('30', 71999010), email: correo('tecnica3.mendoza'), nivel: 'Secundaria', gestion: 'estatal', alumnos: 560, dir: ['San Martín', '1450', 'Mendoza', 'Mendoza', 'M5500'], enc: 'encMza', docentes: [] },
  ];
  const inst = {};
  const miembro = {};
  for (const e of ESCUELAS) {
    inst[e.clave] = (
      await uno(
        `INSERT INTO institutions (legal_name, tax_id, status, email, phone, student_count, street, number, city, province, postal_code, level_id, management_type, billing_entity_name, created_at)
         VALUES ($1, $2, 'active', $3, '011 4000-0000', $4, $5, $6, $7, $8, $9, $10, $11, $1::text, $12) RETURNING id`,
        [e.nombre, e.cuit, e.email, e.alumnos, ...e.dir, niveles[e.nivel], e.gestion, fecha(hoy, -110)],
      )
    ).id;
    await db.query(`INSERT INTO institution_levels (institution_id, level_id) VALUES ($1, $2)`, [inst[e.clave], niveles[e.nivel]]);
    const alta = async (clave, rol) =>
      (
        await uno(
          `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, invited_at, joined_at)
           VALUES ($1, $2, $3, $4, 'active', $5, $5) RETURNING id`,
          [inst[e.clave], u[clave], CUENTAS.find((c) => c.clave === clave).email, rol, fecha(hoy, -105)],
        )
      ).id;
    miembro[e.enc] = await alta(e.enc, 'encargado');
    for (const d of e.docentes) miembro[d] = await alta(d, 'docente');
    suma('institutions');
  }
  // CU-21: una invitación pendiente y una baja.
  await db.query(
    `INSERT INTO institution_members (institution_id, invited_email, role, status, invited_at) VALUES ($1, $2, 'docente', 'invited', $3)`,
    [inst.caba, correo('nueva.docente'), fecha(hoy, -2)],
  );
  await db.query(
    `INSERT INTO institution_members (institution_id, invited_email, role, status, invited_at, revoked_at) VALUES ($1, $2, 'docente', 'revoked', $3, $4)`,
    [inst.caba, correo('docente.anterior'), fecha(hoy, -90), fecha(hoy, -40)],
  );

  const cotizar = async ({ escuela, miembroClave, nivel, ciclo, estado, dias, precio = null, vence = null, items, notas = null }) => {
    const q = await uno(
      `INSERT INTO b2b_quotes (institution_id, requested_by_member_id, base_package_id, billing_cycle, custom_workshops_qty, custom_price, status, valid_until, pdf_url, admin_notes, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 2, $5, $6, $7, $8, $9, $10, $10) RETURNING id, quote_number`,
      [
        inst[escuela],
        miembro[miembroClave],
        paquete[nivel],
        ciclo,
        precio,
        estado,
        vence,
        precio === null ? null : `demo/presupuestos/presupuesto-demo-${escuela}-${estado}.pdf`,
        notas,
        fecha(hoy, dias),
      ],
    );
    for (const [sku, cant] of items) await db.query(`INSERT INTO b2b_quote_items (quote_id, product_id, quantity) VALUES ($1, $2, $3)`, [q.id, p[sku], cant]);
    suma('b2b_quotes');
    return q.id;
  };
  const itemsPaquete = (nivel) => PAQUETES.find((k) => k.nivel === nivel).items;

  const qCaba = await cotizar({ escuela: 'caba', miembroClave: 'encCaba', nivel: 'Primaria', ciclo: 'monthly', estado: 'approved', dias: -95, precio: 85000, vence: dia(hoy, -65), items: itemsPaquete('Primaria'), notas: 'Incluye 2 jornadas de capacitación docente.' });
  await cotizar({ escuela: 'cba', miembroClave: 'encCba', nivel: 'Secundaria', ciclo: 'monthly', estado: 'rejected', dias: -60, precio: 112000, vence: dia(hoy, -30), items: itemsPaquete('Secundaria'), notas: 'Primera propuesta, con 4 jornadas.' });
  const qCba = await cotizar({ escuela: 'cba', miembroClave: 'encCba', nivel: 'Secundaria', ciclo: 'annual', estado: 'approved', dias: -20, precio: 1058400, vence: dia(hoy, 10), items: itemsPaquete('Secundaria') });
  await cotizar({ escuela: 'ros', miembroClave: 'encRos', nivel: 'Inicial', ciclo: 'monthly', estado: 'expired', dias: -80, precio: 62000, vence: dia(hoy, -50), items: itemsPaquete('Inicial') });
  await cotizar({ escuela: 'ros', miembroClave: 'encRos', nivel: 'Inicial', ciclo: 'monthly', estado: 'requested', dias: -2, items: itemsPaquete('Inicial') });
  const qMzaViejo = await cotizar({ escuela: 'mza', miembroClave: 'encMza', nivel: 'Secundaria', ciclo: 'monthly', estado: 'approved', dias: -100, precio: 98000, vence: dia(hoy, -70), items: itemsPaquete('Secundaria') });
  await cotizar({ escuela: 'mza', miembroClave: 'encMza', nivel: 'Secundaria', ciclo: 'annual', estado: 'sent', dias: -4, precio: 1010000, vence: dia(hoy, 26), items: itemsPaquete('Secundaria'), notas: 'Renovación con descuento por ciclo anual.' });

  const sCaba = await uno(
    `INSERT INTO subscriptions (institution_id, quote_id, billing_cycle, agreed_price, status, start_date, next_billing_date, created_at)
     VALUES ($1, $2, 'monthly', 85000, 'active', $3, $4, $5) RETURNING id`,
    [inst.caba, qCaba, dia(hoy, -88), dia(hoy, 4), fecha(hoy, -90)],
  );
  const sCba = await uno(
    `INSERT INTO subscriptions (institution_id, quote_id, billing_cycle, agreed_price, status, created_at) VALUES ($1, $2, 'annual', 1058400, 'pending_payment', $3) RETURNING id`,
    [inst.cba, qCba, fecha(hoy, -6)],
  );
  await db.query(
    `INSERT INTO subscriptions (institution_id, quote_id, billing_cycle, agreed_price, status, start_date, next_billing_date, cancelled_at, created_at)
     VALUES ($1, $2, 'monthly', 98000, 'closed', $3, $4, $5, $6)`,
    [inst.mza, qMzaViejo, dia(hoy, -95), dia(hoy, -35), fecha(hoy, -40), fecha(hoy, -96)],
  );
  suma('subscriptions', 3);

  const pago = async (suscripcion, desde, hasta, monto, metodo, estado, motivo = null) => {
    await db.query(
      `INSERT INTO subscription_payments (subscription_id, period_start, period_end, amount, payment_method, receipt_url, status, rejection_reason, paid_at, created_at)
       VALUES ($1, $2, $3, $4, $5, NULL, $6, $7, $8, $9)`,
      [suscripcion, dia(hoy, desde), dia(hoy, hasta), monto, metodo, estado, motivo, estado === 'approved' ? fecha(hoy, desde + 1) : null, fecha(hoy, desde)],
    );
    suma('subscription_payments');
  };
  await pago(sCaba.id, -88, -58, 85000, 'transfer', 'approved');
  await pago(sCaba.id, -58, -27, 85000, 'mercado_pago', 'approved');
  await pago(sCaba.id, -27, 4, 85000, 'transfer', 'approved');
  await pago(sCaba.id, 4, 34, 85000, 'transfer', 'pending_review');
  await pago(sCba.id, -6, 359, 1058400, 'transfer', 'rejected', 'El comprobante no corresponde al monto acordado: falta la diferencia de IVA.');
  await pago(sCba.id, -1, 364, 1058400, 'purchase_order', 'pending_review');

  // ── Ludoteca de la Escuela N.º 12: flota, préstamos, cuestionario PI y sesiones (CU-22 a CU-29) ────────
  const ejemplares = {};
  let correlativo = 0;
  const altaEjemplar = async (sku, ubicacion, suscripcion, estado = 'intact') => {
    correlativo++;
    const id = (
      await uno(
        `INSERT INTO physical_copies (product_id, supplier_purchase_item_id, asset_code, current_subscription_id, condition_status, location_status, acquired_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [p[sku], itemCompra[sku] ?? null, `ACA-${sku}-${String(correlativo).padStart(4, '0')}`, suscripcion, estado, ubicacion, dia(hoy, -100)],
      )
    ).id;
    (ejemplares[sku] ??= []).push(id);
    suma('physical_copies');
    return id;
  };
  for (const [sku] of itemsPaquete('Primaria')) for (let i = 0; i < 2; i++) await altaEjemplar(sku, 'assigned_to_school', sCaba.id);
  await altaEjemplar('DEMO-GEOM', 'warehouse', null);
  await altaEjemplar('DEMO-GEOM', 'warehouse', null);
  await altaEjemplar('DEMO-FRAC', 'in_maintenance', null, 'damaged');

  // Plantillas PI: la base automática (v1) y la que armó la encargada (v2, activa) con campos propios.
  await db.query(
    `INSERT INTO pi_form_templates (institution_id, version_number, title, is_active, created_by_member_id, created_at) VALUES ($1, 1, 'Seguimiento Estándar Acalud', false, $2, $3)`,
    [inst.caba, miembro.encCaba, fecha(hoy, -88)],
  );
  const plantilla = await uno(
    `INSERT INTO pi_form_templates (institution_id, version_number, title, is_active, created_by_member_id, created_at)
     VALUES ($1, 2, 'Proyecto «Aprender Jugando» 2026', true, $2, $3) RETURNING id`,
    [inst.caba, miembro.encCaba, fecha(hoy, -70)],
  );
  for (const plantillaBase of [inst.cba, inst.ros, inst.mza]) {
    const enc = { [inst.cba]: 'encCba', [inst.ros]: 'encRos', [inst.mza]: 'encMza' }[plantillaBase];
    await db.query(
      `INSERT INTO pi_form_templates (institution_id, version_number, title, is_active, created_by_member_id) VALUES ($1, 1, 'Seguimiento Estándar Acalud', true, $2)`,
      [plantillaBase, miembro[enc]],
    );
  }
  suma('pi_form_templates', 5);
  const CAMPOS = [
    ['participacion', 'Nivel de participación del grupo', 'scale_1_5', null, true],
    ['objetivo_cumplido', '¿Se cumplió el objetivo de la clase?', 'boolean', null, true],
    ['habilidad_destacada', 'Habilidad que más se observó', 'single_choice', ['Cooperación', 'Comunicación', 'Pensamiento lógico', 'Creatividad'], true],
    ['observaciones', 'Observaciones (sin nombres de alumnos)', 'short_text', null, false],
  ];
  const campo = {};
  for (const [i, [clave, etiqueta, tipo, opciones, obligatorio]] of CAMPOS.entries()) {
    campo[clave] = (
      await uno(
        `INSERT INTO pi_form_fields (template_id, field_key, label, field_type, options_json, is_required, display_order) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7) RETURNING id`,
        [plantilla.id, clave, etiqueta, tipo, opciones === null ? null : JSON.stringify(opciones), obligatorio, i + 1],
      )
    ).id;
  }

  // 12 préstamos devueltos, cada uno con su sesión áulica, repartidos en 8 semanas (curva del dashboard PI).
  const CURSOS = ['4.º A', '4.º B', '5.º A', '6.º B'];
  const OBS = ['Muy buena dinámica en grupos de cuatro.', 'Costó arrancar, después se engancharon.', 'Usamos el juego como cierre de la unidad.', null];
  const HABS = ['Cooperación', 'Comunicación', 'Pensamiento lógico', 'Creatividad'];
  const skus = itemsPaquete('Primaria').map(([sku]) => sku);
  for (let i = 0; i < 12; i++) {
    const sku = skus[i % skus.length];
    const copia = ejemplares[sku][i % 2];
    const docente = i % 3 === 2 ? 'docCaba2' : 'docCaba1';
    const diasAtras = 56 - i * 4 - (i % 2);
    const prestamo = await uno(
      `INSERT INTO physical_loans (subscription_id, physical_copy_id, teacher_member_id, handled_by_member_id, course_group, loaned_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [sCaba.id, copia, miembro[docente], miembro.encCaba, CURSOS[i % 4], fecha(hoy, -diasAtras)],
    );
    await db.query(`UPDATE physical_loans SET returned_at = $2, return_condition = $3, return_notes = $4 WHERE id = $1`, [
      prestamo.id,
      fecha(hoy, -diasAtras + 0.2),
      i === 7 ? 'incomplete' : 'intact',
      i === 7 ? 'Faltan dos fichas rojas.' : null,
    ]);
    suma('physical_loans');
    const satisfaccion = [4, 5, 3, 4, 5, 4, 5, 3, 4, 5, 5, 4][i];
    const sesion = await uno(
      `INSERT INTO game_sessions (subscription_id, physical_loan_id, product_id, teacher_member_id, template_id, session_date, course_group, student_count, duration_minutes, general_satisfaction, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [sCaba.id, prestamo.id, p[sku], miembro[docente], plantilla.id, dia(hoy, -diasAtras), CURSOS[i % 4], 22 + (i % 7), 40 + (i % 3) * 10, satisfaccion, fecha(hoy, -diasAtras + 0.1)],
    );
    const respuestas = [
      [campo.participacion, null, 2 + ((i * 3) % 4), null, null],
      [campo.objetivo_cumplido, null, null, i % 5 !== 3, null],
      [campo.habilidad_destacada, HABS[i % 4], null, null, null],
    ];
    if (OBS[i % 4]) respuestas.push([campo.observaciones, OBS[i % 4], null, null, null]);
    for (const [campoId, texto, numero, booleano, json] of respuestas) {
      await db.query(
        `INSERT INTO session_field_answers (session_id, field_id, value_text, value_number, value_boolean, value_json) VALUES ($1, $2, $3, $4, $5, $6)`,
        [sesion.id, campoId, texto, numero, booleano, json],
      );
    }
    suma('game_sessions');
  }
  // El ejemplar devuelto incompleto quedó marcado así (CU-24).
  await db.query(`UPDATE physical_copies SET condition_status = 'incomplete' WHERE id = $1`, [ejemplares[skus[7 % skus.length]][1]]);

  // Dos préstamos vigentes: uno reciente y otro de hace 3 semanas (para ver alertas de devolución).
  for (const [sku, docente, dias, curso] of [['DEMO-ROBO', 'docCaba2', -2, '6.º B'], ['DEMO-MAPA', 'docCaba1', -21, '5.º A']]) {
    const copia = ejemplares[sku][0];
    await db.query(
      `INSERT INTO physical_loans (subscription_id, physical_copy_id, teacher_member_id, handled_by_member_id, course_group, loaned_at) VALUES ($1, $2, $3, $4, $5, $6)`,
      [sCaba.id, copia, miembro[docente], miembro.encCaba, curso, fecha(hoy, dias)],
    );
    await db.query(`UPDATE physical_copies SET location_status = 'on_loan' WHERE id = $1`, [copia]);
    suma('physical_loans');
  }

  // CU-19 / CU-34: tickets de servicio en distintos estados.
  const ticket = async (tipo, estado, descripcion, copia, dias, extra = {}) => {
    await db.query(
      `INSERT INTO service_tickets (subscription_id, created_by_member_id, physical_copy_id, ticket_type, status, description, scheduled_date, resolution_notes, is_over_quota, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, $9, $9)`,
      [sCaba.id, miembro.encCaba, copia, tipo, estado, descripcion, extra.programada ?? null, extra.resolucion ?? null, fecha(hoy, dias)],
    );
    suma('service_tickets');
  };
  await ticket('maintenance', 'open', 'Al tablero de «Palabras Encadenadas» se le despegó una esquina.', ejemplares['DEMO-PALA'][1], -3);
  await ticket('replacement', 'resolved', 'Se perdieron las fichas del jugador verde de «Fracciones en Juego».', ejemplares['DEMO-FRAC'][0], -40, { resolucion: 'Se enviaron fichas de reposición.' });
  await ticket('special_workshop', 'scheduled', 'Jornada de capacitación para los docentes de segundo ciclo.', null, -10, { programada: dia(hoy, 9) });

  // ── Reseñas (CU-15, CU-35): publicada, reportada, oculta y con aval institucional ──────────────────────
  const resena = async ({ clave, sku, fuente, ordenN = null, escuela = null, nivel, puntaje, texto, estado = 'published', aval = false, dias }) => {
    const r = await uno(
      `INSERT INTO reviews (user_id, product_id, verification_source, order_id, institution_id, level_applied_id, rating, comment, is_institutional_badge, moderation_status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11) RETURNING id`,
      [u[clave], p[sku], fuente, ordenN ? orden[ordenN] : null, escuela ? inst[escuela] : null, niveles[nivel], puntaje, texto, aval, estado, fecha(hoy, dias)],
    );
    suma('reviews');
    return r.id;
  };
  await resena({ clave: 'comp1', sku: 'DEMO-FRAC', fuente: 'b2c_order', ordenN: 'ACA-DEMO-0001', nivel: 'Primaria', puntaje: 5, texto: 'Lo usé con cuarto grado para introducir fracciones equivalentes y funcionó muy bien en grupos.', dias: -50 });
  await resena({ clave: 'comp1', sku: 'DEMO-PALA', fuente: 'b2c_order', ordenN: 'ACA-DEMO-0001', nivel: 'Primaria', puntaje: 4, texto: 'Divertido para trabajar vocabulario; las consignas de la guía son claras.', dias: -48 });
  const reportada = await resena({ clave: 'comp2', sku: 'DEMO-ROBO', fuente: 'b2c_order', ordenN: 'ACA-DEMO-0004', nivel: 'Secundaria', puntaje: 2, texto: 'Las piezas son chicas y se pierden, compren en otro lado que es más barato.', estado: 'flagged', dias: -30 });
  await db.query(`INSERT INTO review_reports (review_id, user_id) VALUES ($1, $2)`, [reportada, u.comp1]);
  await resena({ clave: 'docCaba1', sku: 'DEMO-MAPA', fuente: 'b2b_ludoteca', escuela: 'caba', nivel: 'Primaria', puntaje: 5, texto: 'En la ludoteca de la escuela lo usamos para repasar regiones; los chicos piden jugarlo de nuevo.', aval: true, dias: -20 });
  await resena({ clave: 'docCaba2', sku: 'DEMO-ROBO', fuente: 'b2b_ludoteca', escuela: 'caba', nivel: 'Primaria', puntaje: 4, texto: 'Excelente para introducir secuencias sin pantallas; conviene armar grupos chicos.', dias: -12 });
  await resena({ clave: 'encCaba', sku: 'DEMO-PALA', fuente: 'b2b_ludoteca', escuela: 'caba', nivel: 'Primaria', puntaje: 3, texto: 'Texto de ejemplo que un administrador ocultó por mencionar datos de un alumno.', estado: 'hidden', dias: -15 });

  return conteo;
}

/**
 * Borra todo lo marcado como demo, en orden inverso a las claves foráneas. Si un juego demo no se puede
 * borrar porque alguien lo compró de verdad o tiene movimientos de kardex (append-only), se desactiva.
 */
export async function limpiarDemo(db) {
  const patron = `%@${DOMINIO}`;
  const filas = async (sql, params = []) => (await db.query(sql, params)).rowCount ?? 0;
  const ids = async (sql, params = []) => (await db.query(sql, params)).rows.map((r) => r.id);
  const resultado = {};

  const usuarios = await ids(`SELECT id FROM users WHERE email LIKE $1`, [patron]);
  const instituciones = await ids(`SELECT id FROM institutions WHERE email LIKE $1`, [patron]);
  const productos = await ids(`SELECT id FROM products WHERE sku LIKE 'DEMO-%'`);
  const suscripciones = await ids(`SELECT id FROM subscriptions WHERE institution_id = ANY($1::uuid[])`, [instituciones]);
  const cotizaciones = await ids(`SELECT id FROM b2b_quotes WHERE institution_id = ANY($1::uuid[])`, [instituciones]);
  const ordenes = await ids(`SELECT id FROM orders WHERE user_id = ANY($1::uuid[]) OR institution_id = ANY($2::uuid[])`, [usuarios, instituciones]);

  // Primero las reseñas: al borrar su orden o su escuela, el SET NULL dejaría la fila sin fuente de verificación.
  resultado.reviews = await filas(
    `DELETE FROM reviews WHERE user_id = ANY($1::uuid[]) OR product_id = ANY($2::uuid[]) OR institution_id = ANY($3::uuid[]) OR order_id = ANY($4::uuid[])`,
    [usuarios, productos, instituciones, ordenes],
  );
  resultado.game_sessions = await filas(`DELETE FROM game_sessions WHERE subscription_id = ANY($1::uuid[])`, [suscripciones]);
  resultado.physical_loans = await filas(`DELETE FROM physical_loans WHERE subscription_id = ANY($1::uuid[])`, [suscripciones]);
  resultado.service_tickets = await filas(`DELETE FROM service_tickets WHERE subscription_id = ANY($1::uuid[])`, [suscripciones]);
  await filas(`DELETE FROM b2b_mp_payments WHERE quote_id = ANY($1::uuid[])`, [cotizaciones]);
  resultado.subscription_payments = await filas(`DELETE FROM subscription_payments WHERE subscription_id = ANY($1::uuid[])`, [suscripciones]);
  // Los ejemplares de la flota demo; los que una escuela real tenga asignados se devuelven al depósito.
  await filas(`UPDATE physical_copies SET current_subscription_id = NULL, location_status = 'warehouse' WHERE current_subscription_id = ANY($1::uuid[]) AND NOT (product_id = ANY($2::uuid[]))`, [suscripciones, productos]);
  resultado.physical_copies = await filas(
    `DELETE FROM physical_copies c WHERE c.product_id = ANY($1::uuid[])
        AND NOT EXISTS (SELECT 1 FROM physical_loans l WHERE l.physical_copy_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM retrieval_items r WHERE r.physical_copy_id = c.id)`,
    [productos],
  );
  resultado.subscriptions = await filas(`DELETE FROM subscriptions WHERE id = ANY($1::uuid[])`, [suscripciones]);
  resultado.b2b_quotes = await filas(`DELETE FROM b2b_quotes WHERE id = ANY($1::uuid[])`, [cotizaciones]);
  await filas(`DELETE FROM pi_form_templates WHERE institution_id = ANY($1::uuid[])`, [instituciones]);
  await filas(`DELETE FROM orders WHERE institution_id = ANY($1::uuid[])`, [instituciones]);
  resultado.institutions = await filas(`DELETE FROM institutions WHERE id = ANY($1::uuid[])`, [instituciones]);

  await filas(`DELETE FROM processed_payments WHERE order_id = ANY($1::uuid[])`, [ordenes]);
  resultado.orders = await filas(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [ordenes]);
  resultado.supplier_purchases = await filas(`DELETE FROM supplier_purchases WHERE recorded_by_user_id = ANY($1::uuid[])`, [usuarios]);
  await filas(`DELETE FROM ludoteca_packages WHERE name LIKE '(Demo) %'`);
  // cart_items → products es RESTRICT: los carritos demo se van antes que los juegos.
  await filas(`DELETE FROM carts WHERE user_id = ANY($1::uuid[])`, [usuarios]);

  let borrados = 0;
  let desactivados = 0;
  for (const id of productos) {
    await db.query('SAVEPOINT producto_demo');
    try {
      await db.query(`DELETE FROM products WHERE id = $1`, [id]);
      await db.query('RELEASE SAVEPOINT producto_demo');
      borrados++;
    } catch {
      await db.query('ROLLBACK TO SAVEPOINT producto_demo');
      await db.query(`UPDATE products SET is_active = false WHERE id = $1`, [id]);
      desactivados++;
    }
  }
  resultado.products = borrados;
  resultado.products_desactivados = desactivados;
  resultado.editorial_partners = await filas(`DELETE FROM editorial_partners WHERE slug LIKE 'demo-%' AND NOT EXISTS (SELECT 1 FROM products p WHERE p.editorial_partner_id = editorial_partners.id)`);
  await filas(`DELETE FROM institution_members WHERE invited_email LIKE $1 AND user_id IS NULL`, [patron]);
  resultado.users = await filas(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [usuarios]);
  return resultado;
}
