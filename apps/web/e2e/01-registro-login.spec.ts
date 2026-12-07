import { expect, test } from '@playwright/test';
import { sinViolacionesGraves } from './ayudas/a11y';
import { sql } from './ayudas/db';
import { CONTRASENA, correoNuevo, enviarIngreso, ingresar, registrarse } from './ayudas/usuarios';

test.describe('CU-01/02/03 · registro, ingreso y salida', () => {
  test('las pantallas públicas de acceso no tienen violaciones graves de accesibilidad', async ({ page }) => {
    for (const ruta of ['/registro', '/login', '/recuperar']) {
      await page.goto(ruta);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await sinViolacionesGraves(page, ruta);
    }
  });

  test('alta con cuenta nueva, salida y nuevo ingreso', async ({ page }) => {
    const email = correoNuevo();
    await registrarse(page, email);
    expect(sql(`SELECT role::text || ':' || email_verified FROM users WHERE email = '${email}'`)).toBe('buyer:false');

    await page.goto('/cuenta');
    await expect(page.getByRole('heading', { name: /Hola, Ana/ })).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await expect(page.getByRole('link', { name: 'Ingresar' }).first()).toBeVisible();

    await ingresar(page, email);
    await page.goto('/cuenta');
    await expect(page.getByRole('heading', { name: /Hola, Ana/ })).toBeVisible();
  });

  test('anti-bot: enviar el formulario de inmediato no crea la cuenta', async ({ page }) => {
    const email = correoNuevo('rapido');
    await page.goto('/registro');
    await page.getByLabel('Nombre y apellido').fill('Bot Veloz');
    await page.getByLabel('Correo electrónico').fill(email);
    await page.getByLabel('Contraseña', { exact: true }).fill(CONTRASENA);
    await page.getByLabel('Confirmar contraseña').fill(CONTRASENA);
    await page.getByRole('checkbox', { name: /Acepto los/ }).check();
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await expect(page.getByText('No pudimos procesar el registro. Intentá nuevamente.')).toBeVisible();
    expect(sql(`SELECT count(*) FROM users WHERE email = '${email}'`)).toBe('0');
  });

  test('ingreso con contraseña incorrecta muestra un error y no abre sesión', async ({ page }) => {
    const email = correoNuevo();
    await registrarse(page, email);
    await page.context().clearCookies();
    await enviarIngreso(page, email, 'Otra-contrasena-incorrecta9');
    await expect(page.locator('.alerta--error')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });
});
