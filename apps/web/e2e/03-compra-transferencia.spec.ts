import { expect, test } from '@playwright/test';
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
});
