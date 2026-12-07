import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../../platform/db/pg.module';
import { programarTarea } from '../../../platform/scheduler/tarea-periodica';
import { VencerOrdenes } from '../application/vencer-ordenes';

const CLAVE_BLOQUEO = 7301;
const CADA_15_MIN = 15 * 60 * 1000;

/** V1 · Corre `VencerOrdenes` cada 15 minutos (y 30 s después de arrancar, por si la API estuvo dormida). */
@Injectable()
export class VencimientoOrdenesWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private detener: (() => void) | null = null;
  private readonly log = new Logger('VencimientoOrdenes');

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly vencer: VencerOrdenes,
  ) {}

  onApplicationBootstrap(): void {
    // En tests el temporizador no arranca: los tests llaman al caso de uso a mano.
    if (process.env.NODE_ENV === 'test') return;
    this.detener = programarTarea({
      nombre: 'vencimiento-ordenes',
      pool: this.pool,
      claveBloqueo: CLAVE_BLOQUEO,
      intervaloMs: CADA_15_MIN,
      primeraEnMs: 30_000,
      ejecutar: async () => {
        const r = await this.vencer.ejecutar();
        if (r.vencidas > 0) this.log.log(`Órdenes vencidas: ${r.vencidas} de ${r.revisadas} revisadas`);
      },
    });
  }

  onModuleDestroy(): void {
    this.detener?.();
  }
}
