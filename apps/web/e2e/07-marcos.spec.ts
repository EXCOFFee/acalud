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

/** Tablas visibles cuyo contenido es más ancho que su marco (con sus encabezados, para el mensaje). */
async function tablasDesbordadas(page: Page, dentroDeModal = false): Promise<string[]> {
  return page.evaluate((modal) =>
    [...document.querySelectorAll<HTMLElement>('.tabla-wrap')]
      .filter((t) => t.offsetParent !== null && Boolean(t.closest('dialog')) === modal)
      .filter((t) => t.scrollWidth > t.clientWidth + 1)
      .map((t) => `${t.scrollWidth}>${t.clientWidth} ${[...t.querySelectorAll('th')].map((th) => th.textContent?.trim()).join('|')}`),
  dentroDeModal);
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

  const PANTALLAS_ADMIN = ['/admin/productos', '/admin/editoriales', '/admin/taxonomia', '/admin/paquetes', '/admin/cotizaciones', '/admin/inventario', '/admin/ordenes', '/admin/suscripciones', '/admin/resenas', '/admin/metricas'];

  test('V150/V151 · en escritorio las tablas del Backoffice entran en su marco, en todas sus pestañas', async ({ page }) => {
    test.slow();
    for (const ruta of PANTALLAS_ADMIN) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(ruta);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      const pestanas = page.getByRole('tab');
      const cantidad = await pestanas.count();
      for (let i = 0; i < Math.max(1, cantidad); i++) {
        if (cantidad) {
          await pestanas.nth(i).click();
          await page.waitForLoadState('networkidle');
        }
        for (const ancho of [1280, 1440, 1920]) {
          await page.setViewportSize({ width: ancho, height: 900 });
          expect(await tablasDesbordadas(page), `${ruta} pestaña ${i + 1} a ${ancho}px`).toEqual([]);
        }
      }
      // En el celular la tabla puede desplazarse dentro de su marco, pero la página nunca.
      await page.setViewportSize({ width: 390, height: 844 });
      const { scroll, visible } = await anchoDePagina(page);
      expect(scroll, `${ruta} a 390px`).toBeLessThanOrEqual(visible);
    }
  });

  test('V152 · la tabla del detalle de un lote entra en el modal', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/admin/inventario');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const ver = page.getByRole('button', { name: /^Ver el lote #/ }).first();
    // El lote lo crea la prueba de etiquetas de 04-backoffice, que corre antes en la misma base.
    test.skip((await ver.count()) === 0, 'no hay lotes cargados en esta base');
    await ver.click();
    await expect(page.getByRole('dialog').locator('.tabla-wrap')).toBeVisible();
    for (const ancho of [1280, 1440, 1920]) {
      await page.setViewportSize({ width: ancho, height: 900 });
      expect(await tablasDesbordadas(page, true), `modal del lote a ${ancho}px`).toEqual([]);
    }
  });

  test('V155 · un correo largo corta línea dentro de su dato en el celular', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const ruta of ['/cuenta/correo']) {
      await page.goto(ruta);
      await expect(page.locator('.dato__v').first()).toBeVisible();
      // Peor caso: una dirección sin espacios más larga que el ancho de la pantalla.
      await page.evaluate(() => {
        for (const v of document.querySelectorAll('.dato__v')) v.textContent = 'una.direccion.muy.larga.de.prueba@institucion-educativa.edu.ar';
      });
      expect(await datosDesbordados(page), `${ruta}: datos desbordados`).toEqual([]);
      const { scroll, visible } = await anchoDePagina(page);
      expect(scroll, `${ruta}: la página se desplaza de costado`).toBeLessThanOrEqual(visible);
    }
  });

  test('V158 · en pantallas anchas el nombre del usuario entra completo en el header', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin');
    const nombre = page.locator('.nav__nombre');
    await expect(nombre).toBeVisible();
    // El texto completo queda a mano aunque se recorte: title (mouse) y aria-label del enlace.
    await expect(nombre).toHaveAttribute('title', (await nombre.textContent()) ?? '');
    await nombre.evaluate((s) => {
      s.textContent = 'Administración Acalud (demo)';
    });
    const medir = () => page.evaluate(() => {
      const s = document.querySelector<HTMLElement>('.nav__nombre')!;
      const h = document.querySelector<HTMLElement>('header')!;
      return { cortado: s.scrollWidth > s.clientWidth, header: h.scrollWidth <= h.clientWidth };
    });
    for (const ancho of [1440, 1920]) {
      await page.setViewportSize({ width: ancho, height: 900 });
      expect(await medir(), `a ${ancho}px`).toEqual({ cortado: false, header: true });
    }
    // Más angosto puede recortarse con «…», pero el header nunca se desborda.
    await page.setViewportSize({ width: 1280, height: 900 });
    expect((await medir()).header, 'header a 1280px').toBe(true);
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

test.describe('V156 · cabecera de las pantallas de ingreso', () => {
  for (const ruta of ['/login', '/registro']) {
    test(`${ruta}: la flecha «Volver» no queda debajo del logo y se puede tocar`, async ({ page }) => {
      await page.goto(ruta);
      const volver = page.getByRole('button', { name: 'Volver' });
      const marca = page.locator('.auth__panel .marca');
      await expect(volver).toBeVisible();
      for (const ancho of [1440, 768, 390]) {
        await page.setViewportSize({ width: ancho, height: 844 });
        const [v, m] = [await volver.boundingBox(), await marca.boundingBox()];
        if (!v || !m) throw new Error('sin caja');
        const seTocan = v.x < m.x + m.width && m.x < v.x + v.width && v.y < m.y + m.height && m.y < v.y + v.height;
        expect(seTocan, `flecha sobre el logo a ${ancho}px`).toBe(false);
        expect(Math.min(v.width, v.height), `área táctil a ${ancho}px`).toBeGreaterThanOrEqual(44);
        // Un toque en el centro de la flecha cae en la flecha, no en otro elemento encima.
        const tocado = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label') ?? null, { x: v.x + v.width / 2, y: v.y + v.height / 2 });
        expect(tocado, `toque en la flecha a ${ancho}px`).toBe('Volver');
      }
    });
  }
});
