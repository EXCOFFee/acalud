import { defineConfig, devices } from '@playwright/test';
import { configBase } from './playwright.config';

// Pruebas del build móvil de la APK (ADR-006, V99): el mismo stack que las E2E de la web, pero con
// el export de `node scripts/build-movil.mjs --api-local` y un viewport de celular.
// Uso: `pnpm --filter @acalud/web e2e:movil`. El escáner nativo no existe en el navegador.
export default defineConfig({
  ...configBase,
  testDir: './e2e/movil',
  testIgnore: [],
  projects: [{ name: 'android', use: { ...devices['Pixel 7'] } }],
});
