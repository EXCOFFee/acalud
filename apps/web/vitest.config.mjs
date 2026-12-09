import { defineConfig } from 'vitest/config';

// Pruebas unitarias de la web (las de navegador real son de Playwright, en e2e/).
export default defineConfig({
  test: {
    include: ['lib/**/*.test.{ts,mjs}', 'scripts/**/*.test.mjs'],
  },
});
