import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext, type Page, test } from '@playwright/test';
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

const sinScrollHorizontal = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test.describe('APK · build móvil (Módulo B)', () => {
  test('el ingreso es solo para ludotecas: una cuenta de la tienda ve el aviso del CU y no entra', async ({ page, request }) => {
    const email = await cuentaNueva(request, 'b2c-apk');

    await page.goto('/login');
    await expect(page.getByRole('link', { name: 'Creá una' })).toHaveCount(0);
    await expect(page.getByText('Pedile a tu escuela que te invite')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Secciones de la app' })).toHaveCount(0); // sin sesión, sin barra
    await sinViolacionesGraves(page, '/login (APK)');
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
    await sinViolacionesGraves(page, '/app');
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
});
