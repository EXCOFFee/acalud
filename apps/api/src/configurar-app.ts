import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { ProblemDetailsFilter } from './platform/http/problem-details.filter';

/**
 * Configuración común de la app Nest, compartida entre `main.ts` (runtime) y el harness de
 * integración (Testcontainers), para que ambos levanten la app idéntica.
 */
export function configurarApp(app: INestApplication): void {
  // Detrás del proxy de Render: `req.ip` es la IP real del cliente (límite de intentos, auditoría).
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  // CU-03 RNF-02: toda respuesta a un pedido con credenciales (cookie o Bearer) es privada y no se
  // guarda en caché: tras cerrar sesión, "Atrás" no puede mostrar datos de la cuenta anterior.
  // Una ruta que fije su propia política (p. ej. `private, no-store`) la conserva.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.headers.authorization !== undefined || (req.headers.cookie ?? '').includes('acalud_sesion=')) {
      res.setHeader('Cache-Control', 'no-store');
      res.vary('Cookie');
      res.vary('Authorization');
    }
    next();
  });

  // Prefijo de versión de la API (contrato 2.4: servers = /api/v1).
  app.setGlobalPrefix('api/v1');

  // Errores en RFC 9457 Problem Details con trace_id (2.4 §4).
  app.useGlobalFilters(new ProblemDetailsFilter());

  // La web comparte sitio con la API vía rewrites de Vercel (ADR-004); la APK usa Bearer
  // desde el WebView de Capacitor, cuyo origen es https://localhost (Android) o
  // capacitor://localhost (iOS). Se permiten explícitamente (nunca '*' con credentials).
  app.enableCors({
    origin: [
      process.env.WEB_BASE_URL ?? 'http://localhost:3001',
      'https://localhost',
      'capacitor://localhost',
    ],
    credentials: true,
  });

  // Cierra el pool de PG y demás recursos al terminar (onModuleDestroy).
  app.enableShutdownHooks();
}
