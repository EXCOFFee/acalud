import { Logger, Module, type OnModuleInit } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../../platform/db/pg.module';
import { avisoDestinoContacto, destinoContacto, EnviarContacto } from '../application/enviar-contacto';
import { OUTBOX_CONTACTO, type OutboxContactoPort } from '../domain/ports/outbox.port';
import { ContactoController } from './http/contacto.controller';
import { OutboxContactoRepositoryPg } from './persistencia/outbox-contacto.repository.pg';

/** V136 · Contacto institucional: el formulario de la portada termina en el outbox de emails. */
@Module({
  controllers: [ContactoController],
  providers: [
    { provide: OUTBOX_CONTACTO, useFactory: (pool: Pool): OutboxContactoPort => new OutboxContactoRepositoryPg(pool), inject: [PG_POOL] },
    {
      provide: EnviarContacto,
      useFactory: (outbox: OutboxContactoPort): EnviarContacto => new EnviarContacto(outbox, destinoContacto(process.env)),
      inject: [OUTBOX_CONTACTO],
    },
  ],
})
export class ContactoModule implements OnModuleInit {
  onModuleInit(): void {
    const aviso = avisoDestinoContacto(process.env);
    if (aviso !== null && process.env.NODE_ENV !== 'test') new Logger('Contacto').warn(aviso);
  }
}
