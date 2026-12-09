import { test as base, expect } from '@playwright/test';

/**
 * V107 · `test` de Playwright con un control automático de la CSP (scripts/csp.mjs + vercel.json):
 * si en la prueba el navegador bloquea algo por la Content-Security-Policy, la prueba falla y dice
 * qué se bloqueó. Así un script en línea nuevo sin hash, o una conexión a otro dominio, no pasa
 * en silencio.
 */
export const test = base.extend<{ sinViolacionesCsp: void }>({
  sinViolacionesCsp: [
    async ({ page }, usar) => {
      const bloqueos: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) bloqueos.push(m.text());
      });
      await usar();
      expect(bloqueos, 'el navegador bloqueó recursos por la CSP').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
