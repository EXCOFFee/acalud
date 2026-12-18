import type { Page } from '@playwright/test';
import { expect, test } from './ayudas/test';
import { correoNuevo, ingresar, registrarse } from './ayudas/usuarios';

/**
 * V157 · «Saltar al contenido» (WCAG 2.4.1): es lo primero del documento, siempre tiene a dónde
 * llevar, y una redirección automática no lo deja enfocado y a la vista encima del header.
 */

/** El enlace está oculto arriba de la pantalla salvo que tenga foco de teclado. */
async function saltarSeVe(page: Page): Promise<boolean> {
  return page.locator('.saltar-contenido').evaluate((a) => a.getBoundingClientRect().bottom > 0);
}

test.describe('V157 · saltar al contenido', () => {
  test('cada pantalla tiene un único destino #contenido y el enlace es el primer Tab', async ({ page }) => {
    const email = correoNuevo('saltar');
    await registrarse(page, email);
    await page.context().clearCookies();
    await ingresar(page, email);

    for (const ruta of ['/', '/catalogo', '/terminos', '/privacidad', '/cuenta', '/cuenta/correo']) {
      await page.goto(ruta);
      await expect(page.locator('#contenido'), `${ruta}: destino del enlace`).toHaveCount(1);
      await expect(page.locator('.saltar-contenido'), `${ruta}: un solo enlace`).toHaveCount(1);
      await page.keyboard.press('Tab');
      await expect(page.locator('.saltar-contenido'), `${ruta}: primer Tab`).toBeFocused();
      expect(await saltarSeVe(page), `${ruta}: visible con foco de teclado`).toBe(true);
    }
  });

  test('el ingreso también tiene destino', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('#contenido')).toHaveCount(1);
  });

  test('la redirección de /app en la web no deja el enlace a la vista', async ({ page }) => {
    await page.goto('/app');
    await page.waitForURL((u) => u.pathname === '/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await saltarSeVe(page)).toBe(false);
  });
});
