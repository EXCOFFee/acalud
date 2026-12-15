import { expect, test } from './ayudas/test';
import { sinViolacionesGraves } from './ayudas/a11y';
import { sql, ultimoCorreo } from './ayudas/db';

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
    const secciones: ReadonlyArray<readonly [string, string]> = [
      ['quienes-somos', 'Quiénes somos'],
      ['servicios', 'Servicios'],
      ['caracteristicas', 'Características'],
    ];
    for (const [id, titulo] of secciones) {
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
    // V140: «Responder» le contesta al visitante.
    expect(
      sql(`SELECT reply_to FROM outbox_emails WHERE template = 'contacto_recibido' AND body LIKE '%${marca}%' ORDER BY created_at DESC LIMIT 1`),
    ).toBe('docente.contacto@escuela.test');
    await sinViolacionesGraves(page, '/#contacto');
  });

  test('V138 · en el celular la web usa la barra inferior con íconos en lugar de la hamburguesa', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const barra = page.getByRole('navigation', { name: 'Secciones de la tienda' });
    await expect(barra).toBeVisible();
    await expect(page.getByRole('button', { name: 'Abrir menú' })).toBeHidden();
    // CU-003 RN-001: sin hamburguesa, la acción de sesión sigue en la barra de arriba.
    await expect(page.getByRole('banner').getByRole('link', { name: 'Ingresar' })).toBeVisible();
    await expect(barra.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');

    await barra.getByRole('link', { name: 'Catálogo' }).click();
    await expect(page).toHaveURL(/\/catalogo$/);
    await expect(page.getByRole('navigation', { name: 'Secciones de la tienda' }).getByRole('link', { name: 'Catálogo' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await sinViolacionesGraves(page, '/catalogo (390 px)');

    // V140: los avisos se apilan por encima de la barra, no encima de sus pestañas.
    const avisos = await page.getByRole('region', { name: 'Notificaciones' }).boundingBox();
    const caja = await page.getByRole('navigation', { name: 'Secciones de la tienda' }).boundingBox();
    expect(avisos && caja && avisos.y + avisos.height <= caja.y).toBe(true);

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByRole('navigation', { name: 'Secciones de la tienda' })).toBeHidden();
  });

  test('V140 · sin sesión confirmada, Cuenta lleva a Ingresar y nunca a una pantalla privada', async ({ page }) => {
    // La respuesta de la sesión se demora: mientras tanto el link ya tiene que apuntar a /login.
    await page.route('**/api/v1/me', async (ruta) => {
      await new Promise((r) => setTimeout(r, 1500));
      await ruta.continue();
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const cuenta = page.getByRole('navigation', { name: 'Secciones de la tienda' }).getByRole('link', { name: 'Cuenta' });
    await expect(cuenta).toHaveAttribute('href', '/login');
  });
});
