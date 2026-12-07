import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

export const CONTRASENA = 'Correcta-bateria-caballo-grapa9';

export const correoNuevo = (prefijo = 'e2e'): string => `${prefijo}-${randomUUID().slice(0, 8)}@acalud.test`;

/** Alta por la pantalla real. El formulario exige al menos 3 s en pantalla (anti-bot, V90): se espera como lo haría una persona. */
export async function registrarse(page: Page, email: string, nombre = 'Ana Pérez'): Promise<void> {
  await page.goto('/registro');
  await page.getByLabel('Nombre y apellido').fill(nombre);
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(CONTRASENA);
  await page.getByLabel('Confirmar contraseña').fill(CONTRASENA);
  await page.getByRole('checkbox', { name: /Acepto los/ }).check();
  await page.waitForTimeout(3200);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('heading', { name: '¡Cuenta creada!' })).toBeVisible();
}

/** Completa y envía el formulario de ingreso, sin esperar el resultado (sirve también para credenciales malas). */
export async function enviarIngreso(page: Page, email: string, contrasena = CONTRASENA): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(contrasena);
  await page.getByRole('button', { name: 'Ingresar', exact: true }).click();
}

/** Ingreso exitoso: espera a salir de /login (la sesión ya quedó abierta). */
export async function ingresar(page: Page, email: string, contrasena = CONTRASENA): Promise<void> {
  await enviarIngreso(page, email, contrasena);
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}
