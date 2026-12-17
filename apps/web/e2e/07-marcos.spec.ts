import type { Page } from '@playwright/test';
import { expect, test } from './ayudas/test';
import { volverAdmin } from './ayudas/db';
import { correoNuevo, ingresar, registrarse } from './ayudas/usuarios';

/**
 * V149–V153 · Todo dentro de su marco: ninguna tarjeta, tabla o modal deja contenido afuera de su
 * borde en escritorio, y en el celular la página nunca se desplaza de costado.
 */

/** Hijos de cada `.dato` que se salen por la derecha de su tarjeta (con el texto, para el mensaje de error). */
async function datosDesbordados(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.dato')]
      .filter((d) => d.offsetParent !== null)
      .filter((d) => {
        const borde = d.getBoundingClientRect().right;
        return d.scrollWidth > d.clientWidth + 1 || [...d.children].some((h) => h.getBoundingClientRect().right > borde + 1);
      })
      .map((d) => (d.textContent ?? '').trim()),
  );
}

async function anchoDePagina(page: Page): Promise<{ scroll: number; visible: number }> {
  return page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, visible: document.documentElement.clientWidth }));
}

test.describe('V149–V153 · todo dentro de su marco', () => {
  test.beforeEach(async ({ page }) => {
    const admin = correoNuevo('admin-marcos');
    await registrarse(page, admin);
    volverAdmin(admin);
    await page.context().clearCookies();
    await ingresar(page, admin);
  });

  test('V149 · las tarjetas de KPI contienen hasta el valor más largo', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/admin/metricas');
    const tarjetas = page.locator('.kpis-dashboard .dato');
    await expect(tarjetas.first()).toBeVisible();

    // Peor caso: montos y textos más largos que cualquier dato real de la demo.
    await page.evaluate(() => {
      for (const v of document.querySelectorAll('.kpis-dashboard .dato__v')) v.textContent = '$ 99.999.999 · 45,84 % · 1 de 4 préstamos por ejemplar';
    });
    for (const ancho of [1280, 1440, 1920, 390]) {
      await page.setViewportSize({ width: ancho, height: 900 });
      expect(await datosDesbordados(page), `tarjetas desbordadas a ${ancho}px`).toEqual([]);
    }
  });

  test('V149 · un texto oculto para lectores dentro de una tabla no estira la página en el celular', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin/productos');
    const ultimaCelda = page.locator('.tabla-wrap tbody tr:first-child td:last-child');
    await expect(ultimaCelda).toBeVisible();

    // Como el «5 de 5» de la columna Satisfacción del tablero: .visually-hidden es absoluto y queda
    // al final de una fila más ancha que la pantalla.
    await ultimaCelda.evaluate((td) => {
      const oculto = document.createElement('span');
      oculto.className = 'visually-hidden';
      oculto.textContent = '5 de 5';
      td.append(oculto);
    });
    const { scroll, visible } = await anchoDePagina(page);
    expect(scroll, 'la página se desplaza de costado').toBeLessThanOrEqual(visible);
  });
});
