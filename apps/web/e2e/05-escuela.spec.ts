import { expect, test } from './ayudas/test';
import { sinViolacionesGraves } from './ayudas/a11y';
import { sql, verificarCorreo } from './ayudas/db';
import { correoNuevo, registrarse } from './ayudas/usuarios';

/** CUIT con dígito verificador válido (módulo 11) a partir de 10 dígitos al azar, para no chocar entre corridas. */
function cuitNuevo(): string {
  const base = `30${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((acc, p, i) => acc + p * Number(base[i]), 0);
  const resto = 11 - (suma % 11);
  if (resto === 10) return cuitNuevo(); // sin dígito válido: se sortea otro
  return `${base}${resto === 11 ? 0 : resto}`;
}

test.describe('CU-16/22 · escuela: registro de la institución y su ludoteca', () => {
  test('un docente registra su institución, queda como encargado y ve la ludoteca todavía inactiva', async ({ page }) => {
    const email = correoNuevo('encargada');
    await registrarse(page, email);
    verificarCorreo(email);

    await page.goto('/institucion');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await sinViolacionesGraves(page, '/institucion');

    await page.goto('/institucion/registrar');
    await expect(page.getByRole('heading', { name: 'Registrá tu institución' })).toBeVisible();
    await sinViolacionesGraves(page, '/institucion/registrar');

    const cuit = cuitNuevo();
    await page.getByLabel('Nombre legal / Denominación del establecimiento *').fill('Escuela N° 7 E2E');
    await page.getByLabel('CUIT *').fill(cuit);
    await page.getByRole('radio', { name: 'Estatal' }).check();
    await page.getByRole('checkbox', { name: 'Primaria' }).check();
    await page.getByLabel('Calle *').fill('Av. Siempreviva');
    await page.getByLabel('Número *').fill('742');
    await page.getByLabel('Localidad *').fill('Quilmes');
    await page.getByLabel('Provincia *').fill('Buenos Aires');
    await page.getByLabel('Código postal *').fill('1878');
    await page.getByLabel('Correo electrónico institucional *').fill(correoNuevo('escuela'));
    await page.getByRole('button', { name: 'Registrar Institución' }).click();

    await page.waitForURL((u) => u.pathname === '/institucion' || u.pathname === '/institucion/');
    await expect(page.getByText('Sos el encargado principal de tu institución.')).toBeVisible();
    expect(sql(`SELECT count(*) FROM institutions WHERE tax_id = '${cuit}'`)).toBe('1');
    expect(sql(`SELECT m.role::text FROM institution_members m JOIN users u ON u.id = m.user_id WHERE u.email = '${email}'`)).toBe('encargado');

    // Ludoteca: sin suscripción activa se explica y se ofrece el camino (CU-22 A2).
    await page.goto('/institucion/ludoteca');
    await expect(page.getByRole('heading', { name: 'Catálogo de Ludoteca' })).toBeVisible();
    await expect(page.getByText('La ludoteca escolar aún no se encuentra activa.')).toBeVisible();
    await sinViolacionesGraves(page, '/institucion/ludoteca');

    for (const ruta of ['/institucion/suscripcion', '/institucion/plantel']) {
      await page.goto(ruta);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await sinViolacionesGraves(page, ruta);
    }
  });

  test('un CUIT con dígito verificador incorrecto se rechaza junto al campo', async ({ page }) => {
    await registrarse(page, correoNuevo('encargada'));
    await page.goto('/institucion/registrar');
    await page.getByLabel('Nombre legal / Denominación del establecimiento *').fill('Escuela Mala');
    await page.getByLabel('CUIT *').fill('30-71234567-9');
    await page.getByRole('radio', { name: 'Privada' }).check();
    await page.getByRole('checkbox', { name: 'Inicial' }).check();
    await page.getByLabel('Calle *').fill('X');
    await page.getByLabel('Número *').fill('1');
    await page.getByLabel('Localidad *').fill('X');
    await page.getByLabel('Provincia *').fill('X');
    await page.getByLabel('Código postal *').fill('1000');
    await page.getByLabel('Correo electrónico institucional *').fill(correoNuevo('escuela'));
    await page.getByRole('button', { name: 'Registrar Institución' }).click();
    await expect(page.getByLabel('CUIT *')).toBeFocused();
    // V148: el mensaje explica que falla el dígito verificador (no la cantidad de dígitos).
    await expect(page.getByText('Revisá el CUIT: el último dígito no coincide con los anteriores.', { exact: false })).toBeVisible();
  });

  test('V148 · BUG-054: el CUIT de ejemplo del propio campo pasa la validación y el campo no admite más de 13 caracteres', async ({ page }) => {
    await registrarse(page, correoNuevo('encargada'));
    await page.goto('/institucion/registrar');
    const cuit = page.getByLabel('CUIT *');
    // Lo que hizo el equipo: tipear 16 dígitos. El campo corta en 13 (11 dígitos y 2 guiones).
    await cuit.pressSequentially('3012345678912234');
    await expect(cuit).toHaveValue('3012345678912');
    // Copiar el ejemplo que muestra el campo: no puede dar error de CUIT.
    const ejemplo = await cuit.getAttribute('placeholder');
    expect(ejemplo).toMatch(/^\d{2}-\d{8}-\d$/);
    await cuit.fill(ejemplo!);
    await page.getByRole('button', { name: 'Registrar Institución' }).click();
    // Faltan otros obligatorios (el formulario no se envía), pero el CUIT queda sin error.
    await expect(page.getByLabel('Nombre legal / Denominación del establecimiento *')).toBeFocused();
    await expect(cuit).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText(/El CUIT tiene 11 dígitos|Revisá el CUIT/)).toHaveCount(0);
  });
});
