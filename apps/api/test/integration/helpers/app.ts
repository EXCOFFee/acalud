import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Client } from 'pg';
import supertest from 'supertest';
import { AppModule } from '../../../src/app.module';
import { configurarApp } from '../../../src/configurar-app';
import { MercadoPagoFakeAdapter } from '../../../src/platform/pagos/mercado-pago-fake.adapter';
import { PAYMENT_PROVIDER } from '../../../src/platform/pagos/payment-provider.port';
import { aplicarMigraciones } from '../../../src/platform/db/migrator';
import { STORAGE_PROVIDER } from '../../../src/platform/storage/storage-provider.port';

const MIGRACIONES_DIR = resolve(process.cwd(), '../../infra/migrations');

export type Peticion = ReturnType<typeof supertest>;

export interface CtxApp {
  app: INestApplication;
  container: StartedPostgreSqlContainer;
  pg: Client; // cliente directo para asserts contra la BD
  request: Peticion;
  /** Contenido subido al StorageProvider fake, clave `bucket/path` — para verificar subida/borrado. */
  storageMock: Map<string, Buffer>;
  /** A7 (CU-33): con `true`, el StorageProvider fake falla al subir, como una caída de Storage. */
  fallarSubidas: (fallar: boolean) => void;
  detener: () => Promise<void>;
}

/**
 * Levanta la app Nest completa (AppModule) contra un PostgreSQL real de Testcontainers, con
 * las migraciones aplicadas. Permite ejercitar los endpoints por HTTP (supertest) y verificar
 * el estado en la BD. Requiere Docker.
 */
export async function levantarApp(): Promise<CtxApp> {
  // CU-01 RNF-02: los tests dan de alta cientos de cuentas desde una misma IP; el tope real se prueba aparte.
  process.env['ACALUD_LIMITE_REGISTRO_POR_HORA'] ??= '100000';
  // Auditoría M-4: el tope global por IP también se prueba aparte (seguridad-http).
  process.env['ACALUD_LIMITE_GLOBAL_POR_MINUTO'] ??= '1000000';
  process.env['ACALUD_LIMITE_REENVIO_POR_HORA'] ??= '100000';
  process.env['ACALUD_LIMITE_CAMBIO_CORREO_POR_HORA'] ??= '100000';
  process.env['ACALUD_LIMITE_RECUPERACION_POR_IP'] ??= '100000';
  process.env['ACALUD_LIMITE_RECUPERACION_POR_CORREO'] ??= '100000';
  process.env['ACALUD_RECUPERACION_PISO_MS'] ??= '0';
  const container = await new PostgreSqlContainer('postgres:16-alpine').start();
  const uri = container.getConnectionUri();

  const migrador = new Client({ connectionString: uri });
  await migrador.connect();
  await aplicarMigraciones(migrador, MIGRACIONES_DIR);
  // NFR-S6 / migración 0020: igual que en producción, las migraciones corren como dueño y la
  // APP se conecta con el rol de permisos mínimos. Así toda la suite prueba que la app funciona
  // sin DDL ni ownership. (La contraseña de test es local al contenedor efímero.)
  await migrador.query(`ALTER ROLE acalud_app LOGIN PASSWORD 'acalud_app_test'`);
  await migrador.end();
  const uriApp = new URL(uri);
  uriApp.username = 'acalud_app';
  uriApp.password = 'acalud_app_test';

  process.env.DATABASE_URL = uriApp.toString(); // lo lee el PgModule al instanciar el pool
  const storageMock = new Map<string, Buffer>();
  let subidasFallan = false;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    // El PaymentProvider real (MercadoPagoAdapter) llama a la API real de MP — en tests se
    // reemplaza por el fake determinista (ADR-006: selección fija en runtime, no en tests).
    .overrideProvider(PAYMENT_PROVIDER)
    .useValue(new MercadoPagoFakeAdapter())
    .overrideProvider(STORAGE_PROVIDER)
    .useValue({
      generarUrlFirmada: async (bucket: string, path: string, exp?: number) => `https://mock-storage.com/${bucket}/${path}?token=mock&exp=${exp}`,
      subirArchivo: async (bucket: string, path: string, contenido: Buffer) => {
        if (subidasFallan) throw new Error('Storage no disponible (simulado)');
        storageMock.set(`${bucket}/${path}`, contenido);
        return { path, urlPublica: `https://mock-storage.com/${bucket}/${path}` };
      },
      eliminarArchivo: async (bucket: string, path: string) => {
        storageMock.delete(`${bucket}/${path}`);
      },
      extraerPathPropio: (bucket: string, url: string) => {
        const prefijo = `https://mock-storage.com/${bucket}/`;
        return url.startsWith(prefijo) ? url.slice(prefijo.length) : null;
      },
    })
    .compile();
  const app = moduleRef.createNestApplication();
  configurarApp(app);
  await app.init();

  const pg = new Client({ connectionString: uri });
  await pg.connect();

  const request = supertest(app.getHttpServer());

  const detener = async (): Promise<void> => {
    await pg.end();
    await app.close();
    await container.stop();
  };

  const fallarSubidas = (fallar: boolean): void => {
    subidasFallan = fallar;
  };

  return { app, container, pg, request, storageMock, fallarSubidas, detener };
}
