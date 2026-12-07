import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../../platform/db/pg.module';
import { programarTarea } from '../../../platform/scheduler/tarea-periodica';
import { VencerPresupuestos } from '../application/vencer-presupuestos';

const CLAVE_BLOQUEO = 7302;
const CADA_HORA = 60 * 60 * 1000;

/** V1 · Corre `VencerPresupuestos` cada hora (y 60 s después de arrancar). La vigencia es por día, no hace falta más. */
@Injectable()
export class VencimientoPresupuestosWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private detener: (() => void) | null = null;
  private readonly log = new Logger('VencimientoPresupuestos');

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly vencer: VencerPresupuestos,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.detener = programarTarea({
      nombre: 'vencimiento-presupuestos',
      pool: this.pool,
      claveBloqueo: CLAVE_BLOQUEO,
      intervaloMs: CADA_HORA,
      primeraEnMs: 60_000,
      ejecutar: async () => {
        const r = await this.vencer.ejecutar();
        if (r.vencidos > 0) this.log.log(`Presupuestos vencidos: ${r.vencidos}`);
      },
    });
  }

  onModuleDestroy(): void {
    this.detener?.();
  }
}
