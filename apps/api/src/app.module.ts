import { Module } from '@nestjs/common';
import { PgModule } from './platform/db/pg.module';
import { AuthModule } from './platform/auth/auth.module';
import { HealthModule } from './platform/health/health.module';
import { EmailModule } from './platform/email/email.module';
import { OutboxModule } from './platform/outbox/outbox.module';
import { StorageModule } from './platform/storage/storage.module';
import { PagosModule } from './platform/pagos/pagos.module';
import { IdentidadModule } from './modules/identidad/infrastructure/identidad.module';
import { CatalogoModule } from './modules/catalogo/infrastructure/catalogo.module';
import { ComprasModule } from './modules/compras/infrastructure/compras.module';
import { ComprobantesModule } from './modules/comprobantes/infrastructure/comprobantes.module';
import { InstitucionalModule } from './modules/institucional/infrastructure/institucional.module';
import { ComunidadModule } from './modules/comunidad/infrastructure/comunidad.module';
import { MetricasModule } from './modules/metricas/infrastructure/metricas.module';
import { ContactoModule } from './modules/contacto/infrastructure/contacto.module';

/**
 * Módulo raíz del monolito modular (ADR-002). Composición: PgModule (conexión global) +
 * cada bounded context (2.3 §2). En la Etapa 1 entra Identidad (auth con transporte dual);
 * los puertos de integración (Compras/Logística/Comprobantes/Email) siguen con adapters fake.
 */
@Module({
  imports: [
    PgModule,
    AuthModule,
    HealthModule,
    EmailModule,
    OutboxModule,
    StorageModule,
    PagosModule,
    IdentidadModule,
    CatalogoModule,
    ComprasModule,
    ComprobantesModule,
    InstitucionalModule,
    ComunidadModule,
    MetricasModule,
    ContactoModule,
  ],
})
export class AppModule {}
