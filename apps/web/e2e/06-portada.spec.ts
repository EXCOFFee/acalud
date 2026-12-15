import { expect, test } from './ayudas/test';
import { sinViolacionesGraves } from './ayudas/a11y';

test.describe('V134 · portada y pie institucional', () => {
  test('el pie tiene columnas con subtítulo, contacto y redes que abren en otra pestaña', async ({ page }) => {
    await page.goto('/');
    const pie = page.getByRole('contentinfo');
    for (const titulo of ['Tienda', 'Escuelas', 'Contacto']) {
      await expect(pie.getByRole('heading', { level: 2, name: titulo })).toBeVisible();
    }
    await expect(pie.getByRole('link', { name: 'contacto@acalud.com.ar' })).toHaveAttribute(
      'href',
      'mailto:contacto@acalud.com.ar',
    );
    for (const red of ['Instagram', 'LinkedIn', 'YouTube']) {
      const enlace = pie.getByRole('link', { name: `${red} (se abre en otra pestaña)` });
      await expect(enlace).toHaveAttribute('target', '_blank');
      await expect(enlace).toHaveAttribute('rel', /noopener/);
    }
    await sinViolacionesGraves(page, '/');
  });

  test('V135 · la portada tiene Quiénes somos, Servicios y Características, y el pie lleva a cada sección', async ({
    page,
  }) => {
    await page.goto('/');
    for (const [id, titulo] of [
      ['quienes-somos', 'Quiénes somos'],
      ['servicios', 'Servicios'],
      ['caracteristicas', 'Características'],
    ]) {
      await expect(page.locator(`section#${id}`).getByRole('heading', { level: 2, name: titulo })).toBeVisible();
      await expect(page.getByRole('contentinfo').getByRole('link', { name: titulo })).toHaveAttribute(
        'href',
        `/#${id}`,
      );
    }
    await expect(page.locator('#servicios').getByRole('link', { name: 'Registrar mi institución' })).toBeVisible();
  });
});
