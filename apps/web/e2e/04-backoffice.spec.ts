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

test.describe('CU-31 paso 10 · etiquetas con QR y Code 128 para la APK (V98)', () => {
  test('al recibir un lote con comodato, cada ejemplar tiene su etiqueta con QR, código de barras y el texto', async ({ page }) => {
    const admin = correoNuevo('admin');
    await registrarse(page, admin);
    volverAdmin(admin);
    await page.context().clearCookies();
    await ingresar(page, admin);

    // Un juego con SKU (base del asset_code ACA-[SKU]-[NNNN]) y su editorial.
    const [productoId, editorialId] = sql(
      `SELECT id || '|' || editorial_partner_id FROM products WHERE sku IS NOT NULL AND editorial_partner_id IS NOT NULL AND is_active ORDER BY name LIMIT 1`,
    ).split('|');
    const alta = await page.request.post('/api/v1/admin/inventario/compras', {
      data: {
        editorial_id: editorialId,
        factura: null,
        fecha: null,
        notas: 'E2E etiquetas',
        items: [{ producto_id: productoId, cantidad: 2, retail: 0, comodato: 2, costo_unitario: 1000 }],
        recibir_ahora: true,
      },
    });
    expect(alta.status()).toBe(201);
    const { numero, compra_id: compraId } = (await alta.json()) as { numero: number; compra_id: string };
    const codigos = sql(
      `SELECT string_agg(pc.asset_code, ',' ORDER BY pc.asset_code) FROM physical_copies pc
         JOIN supplier_purchase_items i ON i.id = pc.supplier_purchase_item_id WHERE i.supplier_purchase_id = '${compraId}'`,
    ).split(',');
    expect(codigos).toHaveLength(2);

    await page.goto('/admin/inventario');
    await page.getByRole('tab', { name: 'Compras a Editoriales / Lotes' }).click();
    await page.getByRole('button', { name: `Ver el lote #${numero}` }).click();

    const hoja = page.locator('.hoja-etiquetas');
    await expect(hoja.getByRole('heading', { name: /Etiquetas \(2\)/ })).toBeVisible();
    const etiquetas = hoja.getByRole('listitem');
    await expect(etiquetas).toHaveCount(2);
    for (const etiqueta of await etiquetas.all()) {
      const texto = (await etiqueta.textContent())?.trim() ?? '';
      expect(codigos).toContain(texto);
      // Dos símbolos SVG generados y decorativos (alt vacío): el código ya está como texto.
      const imgs = etiqueta.locator('img');
      await expect(imgs).toHaveCount(2);
      for (const img of await imgs.all()) {
        await expect(img).toHaveAttribute('alt', '');
        await expect(img).toHaveAttribute('src', /^data:image\/svg\+xml/);
        await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      }
    }
    await sinViolacionesGraves(page, '/admin/inventario (etiquetas)');

    // Al imprimir se ocultan los botones de la hoja.
    await page.emulateMedia({ media: 'print' });
    await expect(hoja.getByRole('button', { name: 'Imprimir etiquetas' })).toBeHidden();
  });
});
