import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

// Pruebas unitarias de la web (las de navegador real son de Playwright, en e2e/).
export default defineConfig({
  esbuild: { jsx: 'automatic' }, // V127: los componentes con JSX se prueban igual que en Next
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  test: {
    include: ['lib/**/*.test.{ts,mjs}', 'components/**/*.test.ts', 'scripts/**/*.test.mjs'],
  },
});
