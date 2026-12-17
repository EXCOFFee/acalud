import { expect, test } from './ayudas/test';
import { comprarPorTransferencia } from './ayudas/compra';
import { sql, verificarCorreo } from './ayudas/db';
import { correoNuevo, registrarse } from './ayudas/usuarios';

test.describe('CU-07/10/11/12 · catálogo, carrito y compra por transferencia', () => {
  test('de la tienda a un pedido por transferencia con el stock reservado', async ({ page }) => {
    const email = correoNuevo('comprador');
    await registrarse(page, email);
    verificarCorreo(email);

    const antes = Number(sql(`SELECT stock FROM products WHERE sku = 'E2E-002'`));
    await comprarPorTransferencia(page, 'Mapas Vivos', 2, true);

    // La reserva descontó el stock y dejó el pedido esperando el pago.
    expect(sql(`SELECT o.status::text FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = '${email}'`)).toMatch(/pending/);
    expect(Number(sql(`SELECT stock FROM products WHERE sku = 'E2E-002'`))).toBe(antes - 2);
  });

  test('V143 · la cantidad de la ficha se puede borrar, reescribir y se ajusta al stock al salir', async ({ page }) => {
    await page.goto('/catalogo');
    await page.getByRole('searchbox', { name: /Buscar por título/ }).fill('Mapas Vivos');
    await page.getByRole('button', { name: 'Aplicar Filtros' }).click();
    await page.getByRole('link', { name: /Mapas Vivos/ }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Mapas Vivos' })).toBeVisible();

    const cantidad = page.getByRole('spinbutton', { name: 'Cantidad', exact: true });
    await cantidad.clear();
    await expect(cantidad).toHaveValue(''); // antes volvía a 1 al instante
    await cantidad.pressSequentially('3');
    await expect(cantidad).toHaveValue('3'); // antes quedaba 13

    // Más que el stock: al salir del campo baja al máximo y lo anuncia.
    await cantidad.fill('99999');
    await cantidad.press('Tab');
    const aviso = page.getByRole('status').filter({ hasText: 'ajustamos la cantidad' });
    await expect(aviso).toBeVisible();
    const disponible = (await aviso.textContent())?.match(/Hay (\d+) unidad/)?.[1];
    expect(Number(disponible)).toBeGreaterThan(0);
    await expect(cantidad).toHaveValue(disponible ?? '');

    // Lo que se agrega al carrito es lo escrito, no un 1 pisado.
    await cantidad.fill('3');
    await page.getByRole('button', { name: 'Agregar al Carrito' }).click();
    await page.goto('/carrito');
    await expect(page.getByRole('group', { name: 'Cantidad de Mapas Vivos' }).getByRole('spinbutton')).toHaveValue('3');
  });
});
