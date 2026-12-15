import { expect, test } from './ayudas/test';
import { sinViolacionesGraves } from './ayudas/a11y';
import { ultimoCorreo } from './ayudas/db';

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

  test('V136 · el formulario de contacto avisa los errores por campo y, completo, deja el mail en el outbox', async ({
    page,
  }) => {
    await page.goto('/#contacto');
    const seccion = page.locator('section#contacto');
    await expect(seccion.getByRole('link', { name: 'contacto@acalud.com.ar' })).toBeVisible();

    // Enviar vacío: un error junto a cada campo y el foco en el primero.
    await seccion.getByRole('button', { name: 'Enviar mensaje' }).click();
    await expect(seccion.getByText('Escribí tu nombre (entre 2 y 80 caracteres).')).toBeVisible();
    await expect(seccion.getByLabel('Nombre')).toBeFocused();

    const marca = `E2E contacto ${Date.now()}`;
    await seccion.getByLabel('Nombre').fill('Docente de prueba');
    await seccion.getByLabel('Correo electrónico').fill('docente.contacto@escuela.test');
    await seccion.getByLabel('Motivo').selectOption('escuela');
    await seccion.getByLabel('Mensaje').fill(`${marca}: queremos <b>sumar</b> la ludoteca.`);
    await seccion.getByRole('button', { name: 'Enviar mensaje' }).click();
    await expect(seccion.getByRole('status')).toContainText('Recibimos tu mensaje');
    await expect(seccion.getByLabel('Nombre')).toHaveValue('');

    const cuerpo = ultimoCorreo('contacto@acalud.test', 'contacto_recibido');
    expect(cuerpo).toContain(marca);
    expect(cuerpo).toContain('&lt;b&gt;sumar&lt;/b&gt;');
    expect(cuerpo).toContain('Mi escuela quiere sumarse');
    await sinViolacionesGraves(page, '/#contacto');
  });
});
