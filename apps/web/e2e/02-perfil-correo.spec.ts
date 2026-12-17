import { randomUUID } from 'node:crypto';
import { expect, test } from './ayudas/test';
import { sinViolacionesGraves } from './ayudas/a11y';
import { enlaceDelCorreo, sql, ultimoCorreo } from './ayudas/db';
import { CONTRASENA, correoNuevo, enviarIngreso, ingresar, registrarse } from './ayudas/usuarios';

test.describe('CU-05/06 · perfil pedagógico y cambio de correo', () => {
  test('guarda el perfil pedagógico y lo conserva al volver a entrar', async ({ page }) => {
    const email = correoNuevo();
    await registrarse(page, email);

    await page.goto('/cuenta');
    await expect(page.getByRole('heading', { name: 'Mi perfil' })).toBeVisible();
    await sinViolacionesGraves(page, '/cuenta');

    await page.getByLabel('Nombre y apellido').fill('Ana María Pérez');
    await page.getByRole('group', { name: /Niveles que enseño/ }).getByRole('checkbox').first().check();
    await page.getByRole('group', { name: /Materias que enseño/ }).getByRole('checkbox').first().check();
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByRole('alert').or(page.getByRole('status')).filter({ hasText: /guard|actualiz/i }).first()).toBeVisible();

    expect(sql(`SELECT full_name FROM users WHERE email = '${email}'`)).toBe('Ana María Pérez');

    await page.reload();
    await expect(page.getByLabel('Nombre y apellido')).toHaveValue('Ana María Pérez');
    await expect(page.getByRole('group', { name: /Niveles que enseño/ }).getByRole('checkbox').first()).toBeChecked();
  });

  test('V145 · el chip elegido muestra el tilde ✓ (no «¹3») y no lo lee el lector de pantalla', async ({ page }) => {
    await registrarse(page, correoNuevo());
    await page.goto('/cuenta');
    const casilla = page.getByRole('group', { name: /Niveles que enseño/ }).getByRole('checkbox').first();
    await casilla.check();
    const contenido = await casilla.evaluate((el) => getComputedStyle(el.closest('label')!, '::before').content);
    expect(contenido).toContain('✓');
    expect(contenido).not.toContain('¹');
    // El nombre accesible de la casilla sigue siendo solo el de la opción, sin el tilde.
    await expect(casilla).toHaveAccessibleName(/^[^✓]+$/);
    await sinViolacionesGraves(page, '/cuenta con un chip elegido');
  });

  for (const ancho of [360, 390]) {
    test(`V146 · a ${ancho}px «Mi perfil» entra en la pantalla aunque el correo sea largo`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 800 });
      // Un correo sin espacios ni guiones (no se puede cortar), como el de las cuentas demo: es lo que antes ensanchaba la tarjeta.
      await registrarse(page, `docente.caba${randomUUID().slice(0, 8)}@demo.acalud.test`);
      await page.goto('/cuenta');
      const formulario = page.getByRole('form', { name: 'Mi perfil' });
      await expect(formulario).toBeVisible();
      await page.getByRole('group', { name: /Materias que enseño/ }).getByRole('checkbox').first().check();

      const dentro = async (nombre: string, caja: { x: number; width: number } | null) => {
        expect(caja, nombre).not.toBeNull();
        expect(caja!.x + caja!.width, `${nombre} se sale por la derecha`).toBeLessThanOrEqual(ancho);
      };
      await dentro('el formulario', await formulario.boundingBox());
      await dentro('el botón Guardar cambios', await page.getByRole('button', { name: 'Guardar cambios' }).boundingBox());
      await dentro('el último chip', await page.locator('.opcion-chip').last().boundingBox());
      const materias = await page.getByRole('group', { name: /Materias que enseño/ }).boundingBox();
      const buscador = await page.getByRole('searchbox').boundingBox();
      expect(buscador!.x + buscador!.width, 'el buscador se sale de su recuadro').toBeLessThanOrEqual(materias!.x + materias!.width);
      const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(desborde, 'hay desplazamiento horizontal').toBeLessThanOrEqual(0);
    });
  }

  test('un nombre demasiado corto se rechaza con un mensaje junto al campo', async ({ page }) => {
    await registrarse(page, correoNuevo());
    await page.goto('/cuenta');
    await page.getByLabel('Nombre y apellido').fill('Al');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Ingresá tu nombre y apellido (entre 3 y 150 caracteres).')).toBeVisible();
    await expect(page.getByLabel('Nombre y apellido')).toBeFocused();
  });

  test('cambio de correo: el enlace del correo nuevo lo confirma y cierra la sesión', async ({ page }) => {
    const actual = correoNuevo('viejo');
    const nuevo = correoNuevo('nuevo');
    await registrarse(page, actual);

    await page.goto('/cuenta/correo');
    await expect(page.getByRole('heading', { name: 'Cambiar correo electrónico' })).toBeVisible();
    await sinViolacionesGraves(page, '/cuenta/correo');

    await page.getByLabel('Nuevo correo electrónico', { exact: true }).fill(nuevo);
    await page.getByLabel('Confirmar nuevo correo electrónico').fill(nuevo);
    await page.getByLabel('Contraseña actual').fill(CONTRASENA);
    await page.getByRole('button', { name: 'Solicitar cambio de correo' }).click();
    await expect(page.getByRole('button', { name: /Cancelar/ })).toBeVisible();

    // Mientras no se abra el enlace, el correo vigente no cambia (RN-06.2).
    expect(sql(`SELECT count(*) FROM users WHERE email = '${actual}'`)).toBe('1');

    const enlace = enlaceDelCorreo(ultimoCorreo(nuevo, 'cambio_email_verificacion'), '/confirmar-correo');
    await page.goto(enlace);
    await expect(page.getByRole('heading', { name: '¡Correo actualizado!' })).toBeVisible();
    await page.waitForURL(/\/login/);

    expect(sql(`SELECT count(*) FROM users WHERE email = '${nuevo}'`)).toBe('1');
    expect(sql(`SELECT count(*) FROM users WHERE email = '${actual}'`)).toBe('0');

    // El correo viejo ya no entra; el nuevo sí.
    await enviarIngreso(page, actual);
    await expect(page.locator('.alerta--error')).toBeVisible();
    await ingresar(page, nuevo);
  });

  test('un enlace de confirmación inventado se rechaza', async ({ page }) => {
    await page.goto('/confirmar-correo?token=inventado');
    await expect(page.locator('.alerta--error')).toBeVisible();
    await sinViolacionesGraves(page, '/confirmar-correo');
  });
});
