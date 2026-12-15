import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';

const PUERTO_API = 3100;
const PUERTO_WEB = 3101;

// Pruebas E2E: navegador real contra la app completa (API compilada + export estático de la web)
// y una base PostgreSQL descartable en Docker. Se preparan con `infra/scripts/e2e-up.sh`.
// Uso: `pnpm --filter @acalud/web e2e`. No entran en el gate de CI (necesitan Docker y navegador).
export const configBase = {
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  // El build móvil (APK, V99) tiene su propia config: playwright.movil.config.ts.
  testIgnore: 'movil/**',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: `http://127.0.0.1:${PUERTO_WEB}`, locale: 'es-AR', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node ../api/dist/main.js',
      url: `http://127.0.0.1:${PUERTO_API}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        NODE_ENV: 'development',
        API_PORT: String(PUERTO_API),
        DATABASE_URL: 'postgresql://acalud_app:e2e@localhost:54329/acalud',
        WEB_BASE_URL: `http://127.0.0.1:${PUERTO_WEB}`,
        API_BASE_URL: `http://127.0.0.1:${PUERTO_API}`,
        SESSION_SECRET: 'e2e-secreto-solo-local',
        // Los topes por IP se prueban en la suite de integración; acá todas las pruebas salen de 127.0.0.1.
        ACALUD_LIMITE_REGISTRO_POR_HORA: '100000',
        ACALUD_LIMITE_REENVIO_POR_HORA: '100000',
        ACALUD_LIMITE_CAMBIO_CORREO_POR_HORA: '100000',
        ACALUD_LIMITE_RECUPERACION_POR_IP: '100000',
        ACALUD_LIMITE_RECUPERACION_POR_CORREO: '100000',
        ACALUD_RECUPERACION_PISO_MS: '0',
        // V140: el destino del contacto queda fijo (el E2E lo busca acá aunque haya EMAIL_FROM en el entorno)
        // y el tope por IP no corta las corridas repetidas en la misma máquina.
        CONTACTO_DESTINO: 'contacto@acalud.test',
        ACALUD_LIMITE_CONTACTO_POR_HORA: '100000',
        // Datos bancarios de mentira: habilitan la transferencia en el checkout.
        ACALUD_CBU: '0000003100000000000001',
        ACALUD_ALIAS: 'acalud.e2e.pruebas',
        ACALUD_CUIT: '30-00000000-0',
        ACALUD_RAZON_SOCIAL: 'Acalud E2E (prueba)',
      },
    },
    {
      command: 'node e2e/servidor.mjs',
      url: `http://127.0.0.1:${PUERTO_WEB}/login`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { E2E_WEB_PORT: String(PUERTO_WEB), E2E_API_PORT: String(PUERTO_API) },
    },
  ],
} satisfies PlaywrightTestConfig;

export default defineConfig(configBase);
