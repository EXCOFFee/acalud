import { expect, type Page } from '@playwright/test';
import { sinViolacionesGraves } from './a11y';

/**
 * Compra `unidades` del juego por la pantalla real, pagando por transferencia (CU-07 a CU-12).
 * Con `auditar` pasa axe en cada pantalla del recorrido. Devuelve cuando ya se ve el resultado del pedido.
 */
export async function comprarPorTransferencia(page: Page, juego: string, unidades = 1, auditar = false): Promise<void> {
  const axe = async (donde: string): Promise<void> => {
    if (auditar) await sinViolacionesGraves(page, donde);
  };

  await page.goto('/catalogo');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await axe('/catalogo');
  // La base de E2E se reutiliza y el backoffice suma juegos en cada corrida: se busca por nombre
  // para no depender de que el juego siga en la primera página.
  await page.getByRole('searchbox', { name: /Buscar por título/ }).fill(juego);
  await page.getByRole('button', { name: 'Aplicar Filtros' }).click();
  await page.getByRole('link', { name: new RegExp(juego) }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: juego })).toBeVisible();
  await axe('/catalogo/juego');
  await page.getByRole('button', { name: 'Agregar al Carrito' }).click();

  await page.goto('/carrito');
  await expect(page.getByRole('heading', { name: 'Tu carrito' })).toBeVisible();
  await expect(page.getByRole('link', { name: juego })).toBeVisible();
  const cantidad = page.getByRole('group', { name: `Cantidad de ${juego}` }).getByRole('spinbutton');
  for (let n = 1; n < unidades; n++) {
    await page.getByRole('button', { name: `Sumar una unidad de ${juego}` }).click();
    await expect(cantidad).toHaveValue(String(n + 1));
  }
  await axe('/carrito');

  await page.getByRole('link', { name: 'Finalizar compra' }).click();
  await expect(page.getByRole('heading', { name: /envío|entrega/i, level: 1 })).toBeVisible();
  await page.getByLabel('Código postal').fill('1856');
  await page.getByRole('button', { name: 'Calcular envío' }).click();
  await page.getByRole('group', { name: 'Modalidad de envío' }).getByRole('radio').first().check();
  await page.getByLabel('Calle').fill('Calle Falsa');
  await page.getByLabel('Número').fill('123');
  await page.getByLabel('Localidad').fill('Glew');
  await page.getByLabel('Provincia').fill('Buenos Aires');
  await axe('/checkout paso 1');
  await page.getByRole('button', { name: /Continuar|Siguiente/ }).click();

  await expect(page.getByRole('heading', { level: 1, name: /pago/i })).toBeFocused();
  await page.getByRole('radio', { name: /Transferencia bancaria/ }).check();
  await axe('/checkout paso 2');
  await page.getByRole('button', { name: 'Revisar el resumen' }).click();

  await expect(page.getByText('Transferencia bancaria').first()).toBeVisible();
  await axe('/checkout paso 3');
  await page.getByRole('button', { name: 'Confirmar Pedido por Transferencia' }).click();

  await page.waitForURL(/\/checkout\/resultado/);
  await expect(page.getByText(/Usá el número de pedido #/)).toBeVisible();
  await axe('/checkout/resultado');
}
