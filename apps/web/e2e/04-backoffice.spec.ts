import { expect, test } from '@playwright/test';
import { sinViolacionesGraves } from './ayudas/a11y';
import { sql, verificarCorreo, volverAdmin } from './ayudas/db';
import { comprarPorTransferencia } from './ayudas/compra';
import { correoNuevo, ingresar, registrarse } from './ayudas/usuarios';

test.describe('CU-32 · Backoffice: confirmar el pago de una transferencia', () => {
  test('el administrador encuentra la orden y confirma el pago; el comprador no entra al Backoffice (A1)', async ({ page }) => {
    // 1) Un comprador hace un pedido por transferencia.
    const comprador = correoNuevo('comprador');
    await registrarse(page, comprador);
    verificarCorreo(comprador);
    await comprarPorTransferencia(page, 'Palabras al Vuelo');

    // 2) A1 · el comprador pega contra el Backoffice: 403 y queda auditado.
    const antes = Number(sql(`SELECT count(*) FROM audit_log WHERE action = 'admin_access_denied'`));
    const denegado = await page.request.get('/api/v1/admin/ordenes');
    expect(denegado.status()).toBe(403);
    expect(Number(sql(`SELECT count(*) FROM audit_log WHERE action = 'admin_access_denied'`))).toBe(antes + 1);

    // 3) Otra persona, ya administradora, abre la bandeja.
    await page.context().clearCookies();
    const admin = correoNuevo('admin');
    await registrarse(page, admin);
    volverAdmin(admin);
    await page.context().clearCookies();
    await ingresar(page, admin);

    await page.goto('/admin/ordenes');
    await expect(page.getByRole('heading', { name: 'Órdenes B2C y Despachos' })).toBeVisible();
    await sinViolacionesGraves(page, '/admin/ordenes');

    await page.getByLabel('Número, nombre o correo').fill(comprador);
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByRole('cell', { name: new RegExp(comprador) })).toBeVisible();
    await expect(page.getByRole('row', { name: new RegExp(comprador) })).toContainText('Pendiente de pago');

    // 4) Confirma el pago recibido.
    await page.getByRole('button', { name: /Gestionar la orden/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await sinViolacionesGraves(page, '/admin/ordenes (ficha)');
    await page.getByRole('button', { name: 'Confirmar Pago Recibido' }).click();
    await page.getByRole('button', { name: 'Confirmar', exact: true }).click();

    await expect
      .poll(() => sql(`SELECT o.status::text FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = '${comprador}'`))
      .toBe('paid');
  });
});
