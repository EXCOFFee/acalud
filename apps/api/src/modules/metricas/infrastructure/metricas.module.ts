import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../../platform/db/pg.module';
import { ExportarMetricas } from '../application/exportar-metricas';
import { VerMetricasComerciales } from '../application/ver-metricas';
import { UOW_METRICAS, type UnidadDeTrabajoMetricas } from '../domain/ports/metricas.repository';
import { AdminMetricasController } from './http/admin-metricas.controller';
import { UnidadDeTrabajoMetricasPg } from './persistencia/metricas.repository.pg';

/** CU-36 (v2) · Tablero comercial interno: lecturas agregadas de B2C, abastecimiento, B2B y flota. */
@Module({
  controllers: [AdminMetricasController],
  providers: [
    { provide: UOW_METRICAS, useFactory: (pool: Pool): UnidadDeTrabajoMetricas => new UnidadDeTrabajoMetricasPg(pool), inject: [PG_POOL] },
    { provide: VerMetricasComerciales, useFactory: (uow: UnidadDeTrabajoMetricas): VerMetricasComerciales => new VerMetricasComerciales(uow), inject: [UOW_METRICAS] },
    {
      provide: ExportarMetricas,
      useFactory: (t: VerMetricasComerciales, uow: UnidadDeTrabajoMetricas): ExportarMetricas => new ExportarMetricas(t, uow),
      inject: [VerMetricasComerciales, UOW_METRICAS],
    },
  ],
})
export class MetricasModule {}
