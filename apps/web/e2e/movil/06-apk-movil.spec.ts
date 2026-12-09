import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from '../ayudas/test';
import { sinViolacionesGraves } from '../ayudas/a11y';
import { sql } from '../ayudas/db';
import { CONTRASENA, correoNuevo, enviarIngreso } from '../ayudas/usuarios';

// ADR-006 / CU-02 A8 (V99) · RFM-01 / RFM-10 (V101) · El build móvil de la APK en un navegador con tamaño de celular.

/** Alta por la API: el build móvil no trae la pantalla de registro. */
async function cuentaNueva(request: APIRequestContext, prefijo: string): Promise<string> {
  const email = correoNuevo(prefijo);
  const r = await request.post('/api/v1/auth/registro', {
    data: { email, contrasena: CONTRASENA, confirmar_contrasena: CONTRASENA, nombre_completo: 'Elena Gómez', acepta_terminos: true, ms_formulario: 5000 },
  });
  expect(r.status()).toBe(201);
  return email;
}

/** Escuela activa con la cuenta como Encargada (el alta real es CU-16, en la web). */
function escuelaCon(email: string): string {
  const nombre = `Escuela APK ${randomUUID().slice(0, 4)}`;
  const cuit = String(Math.floor(Math.random() * 1e11)).padStart(11, '3');
  const id = sql(`INSERT INTO institutions (legal_name, tax_id, email, status) VALUES ('${nombre}', '${cuit}', 'apk-${cuit}@escuela.test', 'active') RETURNING id`).split('\n')[0];
  sql(
    `INSERT INTO institution_members (institution_id, user_id, invited_email, role, status, joined_at)
     SELECT '${id}', id, email, 'encargado', 'active', now() FROM users WHERE email = '${email}'`,
  );
  return nombre;
}

/**
 * Ludoteca activa con una caja en la estantería (el alta real es CU-17 a CU-21: cotización,
 * suscripción y envío, en la web). Devuelve el código impreso en la etiqueta y el juego.
 */
function ludotecaConCaja(email: string): { codigo: string; titulo: string } {
  const sufijo = randomUUID().slice(0, 6).toUpperCase();
  const nombre = escuelaCon(email);
  const inst = sql(`SELECT id FROM institutions WHERE legal_name = '${nombre}'`);
  const miembro = sql(`SELECT id FROM institution_members WHERE institution_id = '${inst}'`);
  const cotizacion = sql(
    `INSERT INTO b2b_quotes (institution_id, requested_by_member_id, billing_cycle) VALUES ('${inst}', '${miembro}', 'monthly') RETURNING id`,
  ).split('\n')[0];
  const suscripcion = sql(
    `INSERT INTO subscriptions (institution_id, quote_id, billing_cycle, agreed_price, status, start_date)
     VALUES ('${inst}', '${cotizacion}', 'monthly', 1000, 'active', current_date) RETURNING id`,
  ).split('\n')[0];
  const titulo = `Juego APK ${sufijo}`;
  const producto = sql(`INSERT INTO products (name, sku, price, is_active) VALUES ('${titulo}', 'APK-${sufijo}', 1000, true) RETURNING id`).split('\n')[0];
  const codigo = `APK-${sufijo}`;
  sql(
    `INSERT INTO physical_copies (product_id, asset_code, current_subscription_id, location_status)
     VALUES ('${producto}', '${codigo}', '${suscripcion}', 'assigned_to_school')`,
  );
  return { codigo, titulo };
}

/** RNFM-01: cada pantalla de la APK pasa axe con WCAG 2.2 AA (incluye el tamaño de los objetivos táctiles). */
const accesible = (page: Page, donde: string): Promise<void> => sinViolacionesGraves(page, donde, { wcag22: true });

/**
 * Espera a que la pantalla termine de cargar: título visible y sin un «Cargando…» a la vista.
 * Solo cuentan los visibles: un diálogo cerrado (por ejemplo, el detalle de Mis sesiones) puede
 * tener el suyo adentro, oculto también para el lector de pantalla.
 */
async function pantallaLista(page: Page): Promise<void> {
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('.estado-carga:visible')).toHaveCount(0);
}

const sinScrollHorizontal = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test.describe('APK · build móvil (Módulo B)', () => {
  test('el ingreso es solo para ludotecas: una cuenta de la tienda ve el aviso del CU y no entra', async ({ page, request }) => {
    const email = await cuentaNueva(request, 'b2c-apk');

    await page.goto('/login');
    await expect(page.getByRole('link', { name: 'Creá una' })).toHaveCount(0);
    await expect(page.getByText('Pedile a tu escuela que te invite')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Secciones de la app' })).toHaveCount(0); // sin sesión, sin barra
    await accesible(page, '/login (APK)');
    expect(await sinScrollHorizontal(page)).toBe(true);

    await enviarIngreso(page, email);
    await expect(page.locator('.alerta--error')).toHaveText(
      'La aplicación móvil es exclusiva para Ludotecas Escolares. Ingresá desde el navegador web para acceder a la tienda o al Backoffice',
    );
    await expect(page).toHaveURL(/\/login/);
  });

  test('una Encargada entra al inicio móvil; la tienda no existe en la APK y salir purga la sesión', async ({ page, request }) => {
    const email = await cuentaNueva(request, 'enc-apk');
    const escuela = escuelaCon(email);

    await enviarIngreso(page, email);
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible();
    await expect(page.getByText(escuela, { exact: true })).toBeVisible();
    await expect(page.getByText('Tu rol: Encargado/a de la ludoteca')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Escanear caja' })).toBeVisible();
    // RFM-10: el resumen operativo del Encargado (ludoteca todavía sin suscripción: sin KPIs del período).
    await expect(page.getByRole('heading', { name: 'Resumen de la ludoteca' })).toBeVisible();
    await expect(page.getByText('Cargando el resumen…')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Préstamos abiertos más antiguos' })).toBeVisible();
    // RFM-01: barra inferior con la sección actual marcada.
    const barra = page.getByRole('navigation', { name: 'Secciones de la app' });
    await expect(barra.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');
    await accesible(page, '/app');
    expect(await sinScrollHorizontal(page)).toBe(true);
    await page.setViewportSize({ width: 360, height: 760 }); // el celular más angosto de los criterios móviles
    expect(await sinScrollHorizontal(page)).toBe(true);
    // La sesión viaja como Bearer (sin cookie, CU-02 A8).
    expect((await page.context().cookies()).some((c) => c.name === 'acalud_sesion')).toBe(false);

    // ADR-006: la tienda y el Backoffice no están en el paquete; el guarda lleva al inicio.
    for (const ruta of ['/catalogo', '/carrito', '/admin']) {
      await page.goto(ruta);
      await expect(page).toHaveURL(/\/app$/);
    }

    // La ludoteca (todavía sin suscripción) no ofrece gestionar la suscripción: eso es de la web.
    await page.getByRole('navigation', { name: 'Secciones de la app' }).getByRole('link', { name: 'Ludoteca' }).click();
    await expect(page.getByText('La ludoteca escolar aún no se encuentra activa.')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Secciones de la app' }).getByRole('link', { name: 'Ludoteca' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('se gestionan desde la web de Acalud')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Dashboard y Reportes del PI' })).toHaveCount(0);

    // CU-03: cerrar sesión vuelve al acceso y no deja el token en el dispositivo.
    await page.getByRole('button', { name: 'Abrir menú' }).click();
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/login/);
    expect(await page.evaluate(() => localStorage.getItem('acalud_token'))).toBeNull();
  });

  test('con dos escuelas se elige la activa y la app la recuerda', async ({ page, request }) => {
    const email = await cuentaNueva(request, 'dos-apk');
    const primera = escuelaCon(email);
    const segunda = escuelaCon(email);

    await enviarIngreso(page, email);
    await expect(page).toHaveURL(/\/app$/);
    const selector = page.getByLabel('Escuela');
    await expect(selector.locator('option')).toHaveCount(2);
    await expect(selector.locator('option', { hasText: primera })).toHaveCount(1);
    await selector.selectOption({ label: segunda });

    // Los accesos y la barra inferior apuntan a la escuela elegida, también después de recargar.
    await page.reload();
    await expect(page.getByLabel('Escuela').locator('option:checked')).toHaveText(segunda);
    const id = await page.getByLabel('Escuela').inputValue();
    await expect(page.getByRole('navigation', { name: 'Accesos de la ludoteca' }).getByRole('link', { name: 'Mis sesiones' })).toHaveAttribute('href', new RegExp(`institucion=${id}`));
    await expect(page.getByRole('navigation', { name: 'Secciones de la app' }).getByRole('link', { name: 'Sesiones' })).toHaveAttribute(
      'href',
      new RegExp(`institucion=${id}`),
    );
  });

  test('RFM-04 · sin cámara (navegador) la caja se busca por su código y muestra lo que se puede hacer', async ({ page, request }) => {
    const email = await cuentaNueva(request, 'esc-apk');
    const caja = ludotecaConCaja(email);

    await enviarIngreso(page, email);
    await expect(page).toHaveURL(/\/app$/);
    await page.getByRole('link', { name: 'Escanear caja' }).click();
    await expect(page).toHaveURL(/\/app\/escanear/);
    await expect(page.getByRole('heading', { name: 'Escanear caja' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Secciones de la app' }).getByRole('link', { name: 'Escanear' })).toHaveAttribute('aria-current', 'page');
    // RNFM-04: fuera de la APK no hay escáner; queda el ingreso manual.
    await expect(page.getByRole('button', { name: 'Abrir la cámara' })).toHaveCount(0);

    const campo = page.getByLabel('Código de la caja');
    await campo.fill('ab');
    await page.getByRole('button', { name: 'Buscar la caja' }).click();
    await expect(page.getByText('Escribí el código tal como figura en la etiqueta')).toBeVisible();
    await expect(campo).toBeFocused();

    // CU-22 A7: una caja que no es de esta ludoteca.
    await campo.fill('OTRA-9999');
    await page.getByRole('button', { name: 'Buscar la caja' }).click();
    await expect(page.locator('.alerta--error')).toHaveText('Este ejemplar no corresponde a la ludoteca activa');

    // La caja propia, escrita en minúsculas como la tipearía alguien apurado.
    await campo.fill(caja.codigo.toLowerCase());
    await page.getByRole('button', { name: 'Buscar la caja' }).click();
    await expect(page.getByRole('heading', { name: caja.titulo })).toBeFocused();
    await expect(page.getByText(`Caja ${caja.codigo}`)).toBeVisible();
    await expect(page.getByText('En estantería')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Prestar esta caja' })).toHaveAttribute('href', /ejemplar=/);
    await expect(page.getByRole('link', { name: 'Ver la ficha del juego' })).toBeVisible();
    await accesible(page, '/app/escanear');
    await page.setViewportSize({ width: 360, height: 760 });
    expect(await sinScrollHorizontal(page)).toBe(true);
  });

  test('RNFM-03 / CU-23 / CU-24 · desde el escáner se presta y se devuelve la caja, y sin conexión no se registra nada', async ({ page, request, context }) => {
    const email = await cuentaNueva(request, 'flujo-apk');
    const caja = ludotecaConCaja(email);
    const prestamosDeLaCaja = (): string =>
      sql(`SELECT count(*) FROM physical_loans l JOIN physical_copies c ON c.id = l.physical_copy_id WHERE c.asset_code = '${caja.codigo}'`);
    const buscarCaja = async (): Promise<void> => {
      await page.getByRole('navigation', { name: 'Secciones de la app' }).getByRole('link', { name: 'Escanear' }).click();
      await page.getByLabel('Código de la caja').fill(caja.codigo);
      await page.getByRole('button', { name: 'Buscar la caja' }).click();
      await expect(page.getByRole('heading', { name: caja.titulo })).toBeVisible();
    };

    await enviarIngreso(page, email);
    await expect(page).toHaveURL(/\/app$/);
    await buscarCaja();

    // CU-23: «Prestar esta caja» llega con el ejemplar ya elegido.
    await page.getByRole('link', { name: 'Prestar esta caja' }).click();
    const ejemplar = page.getByLabel('Ejemplar *');
    await expect(ejemplar.locator('option:checked')).toContainText(caja.codigo);
    await page.getByLabel('Docente que retira *').selectOption({ index: 1 });
    await page.getByLabel('Curso / División *').fill('4° B');

    // RNFM-03: sin red se avisa y no se intenta; lo elegido queda en pantalla.
    await context.setOffline(true);
    await expect(page.getByText('Se requiere conexión a internet para registrar préstamos físicos.')).toBeVisible();
    await page.getByRole('button', { name: 'Confirmar Salida Física' }).click();
    await expect(page.locator('.alerta--error')).toHaveText('Se requiere conexión a internet para registrar préstamos físicos.');
    expect(prestamosDeLaCaja()).toBe('0');
    await expect(page.getByLabel('Curso / División *')).toHaveValue('4° B');
    await accesible(page, 'préstamo sin conexión');

    await context.setOffline(false);
    await page.getByRole('button', { name: 'Confirmar Salida Física' }).click();
    await expect(page.getByText(`Préstamo registrado: ${caja.titulo} (${caja.codigo})`)).toBeVisible();
    expect(prestamosDeLaCaja()).toBe('1');

    // CU-24: la misma caja, escaneada de vuelta, ofrece la devolución y abre su control físico.
    await buscarCaja();
    await expect(page.getByText('Prestado', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Registrar la devolución' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Registrar Devolución' });
    await expect(dialogo).toBeVisible();
    await dialogo.getByRole('radio', { name: /^Íntegro/ }).check();

    await context.setOffline(true);
    await dialogo.getByRole('button', { name: 'Confirmar Devolución Física' }).click();
    await expect(dialogo.locator('.alerta--error')).toHaveText('Se requiere conexión a internet para registrar préstamos físicos.');
    expect(sql(`SELECT count(*) FROM physical_loans l JOIN physical_copies c ON c.id = l.physical_copy_id WHERE c.asset_code = '${caja.codigo}' AND l.returned_at IS NULL`)).toBe('1');
    await accesible(page, 'diálogo de devolución sin conexión');

    await context.setOffline(false);
    await dialogo.getByRole('button', { name: 'Confirmar Devolución Física' }).click();
    await expect(page.getByText(`${caja.titulo} (${caja.codigo}) ya se encuentra disponible nuevamente`)).toBeVisible();
  });

  test('RNFM-01 · cada pantalla del Módulo B en la APK pasa axe (WCAG 2.2 AA) y entra en 360 px', async ({ page, request }) => {
    const email = await cuentaNueva(request, 'a11y-apk');
    const caja = ludotecaConCaja(email);
    await page.setViewportSize({ width: 360, height: 760 });
    await enviarIngreso(page, email);
    await expect(page).toHaveURL(/\/app$/);

    const revisar = async (donde: string): Promise<void> => {
      await pantallaLista(page);
      await accesible(page, donde);
      expect(await sinScrollHorizontal(page), `scroll horizontal en ${donde}`).toBe(true);
    };
    const inicio = page.getByRole('navigation', { name: 'Secciones de la app' }).getByRole('link', { name: 'Inicio' });
    const accesos = page.getByRole('navigation', { name: 'Accesos de la ludoteca' });

    for (const acceso of ['Catálogo de juegos', 'Mis sesiones', 'Préstamos y devoluciones', 'Servicio técnico', 'Invitaciones']) {
      await inicio.click();
      await expect(page).toHaveURL(/\/app(\?|$)/);
      await accesos.getByRole('link', { name: acceso }).click();
      await revisar(acceso);
    }

    // La ficha del juego y el ticket precargado, que se abren desde el escaneo.
    await page.getByRole('navigation', { name: 'Secciones de la app' }).getByRole('link', { name: 'Escanear' }).click();
    await page.getByLabel('Código de la caja').fill(caja.codigo);
    await page.getByRole('button', { name: 'Buscar la caja' }).click();
    await expect(page.getByRole('heading', { name: caja.titulo })).toBeVisible();
    await page.getByRole('link', { name: 'Ver la ficha del juego' }).click();
    await revisar('ficha del juego');

    await page.goBack();
    await page.getByLabel('Código de la caja').fill(caja.codigo);
    await page.getByRole('button', { name: 'Buscar la caja' }).click();
    await page.getByRole('link', { name: 'Reportar un problema' }).click();
    await revisar('nuevo ticket desde el escaneo');
  });

  test('CU-26 A8 · si se corta la señal al guardar la sesión, el reintento usa la misma clave y no la duplica', async ({ page, request }) => {
    const email = await cuentaNueva(request, 'ses-apk');
    const caja = ludotecaConCaja(email);
    // La Encargada se prestó la caja a sí misma para usarla en su curso (CU-23 ya probado arriba).
    sql(
      `WITH c AS (SELECT id, current_subscription_id AS s FROM physical_copies WHERE asset_code = '${caja.codigo}'),
            m AS (SELECT im.id FROM institution_members im JOIN users u ON u.id = im.user_id WHERE u.email = '${email}')
       INSERT INTO physical_loans (subscription_id, physical_copy_id, teacher_member_id, handled_by_member_id, course_group)
       SELECT c.s, c.id, m.id, m.id, '5° A' FROM c, m`,
    );
    sql(`UPDATE physical_copies SET location_status = 'on_loan' WHERE asset_code = '${caja.codigo}'`);

    await enviarIngreso(page, email);
    await expect(page).toHaveURL(/\/app$/);
    await page.getByRole('link', { name: 'Escanear caja' }).click();
    await page.getByLabel('Código de la caja').fill(caja.codigo);
    await page.getByRole('button', { name: 'Buscar la caja' }).click();
    await page.getByRole('link', { name: 'Cargar una sesión con este juego' }).click();

    // El préstamo y su curso llegan precargados.
    await expect(page.getByLabel('Préstamo / Juego utilizado *').locator('option:checked')).toContainText(caja.titulo);
    await expect(page.getByLabel('Curso / División *')).toHaveValue('5° A');
    await page.getByLabel('Alumnos (aprox.) *').fill('24');
    await page.getByLabel('Duración (minutos) *').fill('40');
    await page.locator('.estrellas label', { hasText: '4 de 5' }).click(); // se toca la estrella, como en el teléfono
    await expect(page.getByRole('radio', { name: '4 de 5' })).toBeChecked();
    await accesible(page, 'sesión precargada desde el escáner');

    // El primer envío llega al servidor, pero la respuesta se pierde (como un corte de señal).
    const claves: string[] = [];
    let cortar = true;
    await page.route('**/ludoteca/sesiones', async (ruta) => {
      if (ruta.request().method() !== 'POST') return ruta.continue();
      claves.push(ruta.request().headers()['idempotency-key'] ?? '');
      if (!cortar) return ruta.continue();
      cortar = false;
      await ruta.fetch();
      await ruta.abort('internetdisconnected');
    });
    await page.getByRole('button', { name: 'Guardar Sesión' }).click();
    await expect(page.getByText('No pudimos conectar. Tus respuestas siguen acá: intentá nuevamente.')).toBeVisible();
    await expect(page.getByLabel('Alumnos (aprox.) *')).toHaveValue('24');
    await accesible(page, 'sesión tras el corte de señal');

    await page.getByRole('button', { name: 'Guardar Sesión' }).click();
    await expect(page.getByText('¡Sesión registrada con éxito!')).toBeVisible();
    expect(claves).toHaveLength(2);
    expect(claves[0]).not.toBe('');
    expect(claves[1]).toBe(claves[0]);
    expect(
      sql(`SELECT count(*) FROM game_sessions g JOIN physical_loans l ON l.id = g.physical_loan_id JOIN physical_copies c ON c.id = l.physical_copy_id WHERE c.asset_code = '${caja.codigo}'`),
    ).toBe('1');
  });
});

