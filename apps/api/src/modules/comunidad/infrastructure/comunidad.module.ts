import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../../platform/db/pg.module';
import { CambiarAvalResena, OcultarResena, PublicarResena, VerBandejaResenas, VerResenaAdmin } from '../application/moderar-resenas';
import { UOW_MODERACION, type UnidadDeTrabajoModeracion } from '../domain/ports/moderacion-resenas.repository';
import { AdminResenasController } from './http/admin-resenas.controller';
import { ReportarResena, VerResenasDeJuego } from '../application/resenas-publicas';
import {
  RESENAS_PUBLICAS_REPOSITORY,
  type ResenasPublicasRepository,
  UOW_REPORTES,
  type UnidadDeTrabajoReportes,
} from '../domain/ports/resenas-publicas.repository';
import { ResenasPublicasController } from './http/resenas-publicas.controller';
import { EditarMiResena, PublicarResenaVerificada, VerFormularioResena } from '../application/publicar-resena';
import {
  RESENAS_VERIFICADAS_REPOSITORY,
  type ResenasVerificadasRepository,
  UOW_RESENA_VERIFICADA,
  type UnidadDeTrabajoResenaVerificada,
} from '../domain/ports/resenas-verificadas.repository';
import { ResenasVerificadasController } from './http/resenas-verificadas.controller';
import { ResenasVerificadasRepositoryPg, UnidadDeTrabajoResenaVerificadaPg } from './persistencia/resenas-verificadas.repository.pg';
import { ResenasPublicasRepositoryPg, UnidadDeTrabajoReportesPg } from './persistencia/resenas-publicas.repository.pg';
import { UnidadDeTrabajoModeracionPg } from './persistencia/moderacion-resenas.repository.pg';
import { VerCatalogoPedagogico } from '../application/ver-catalogo-pedagogico';
import {
  CATALOGO_PEDAGOGICO_REPOSITORY,
  type CatalogoPedagogicoRepository,
} from '../domain/ports/catalogo-pedagogico.repository';
import { CatalogoPedagogicoRepositoryPg } from './persistencia/catalogo-pedagogico.repository.pg';
import { CatalogoPedagogicoController } from './http/catalogo-pedagogico.controller';

/** BC6 · Comunidad: reseñas (CU-07/15/35) y catálogo pedagógico. Encuestas y propuestas se retiraron en V93 (etiqueta v1-final). */
@Module({
  controllers: [AdminResenasController,
    ResenasPublicasController,
    ResenasVerificadasController,
    CatalogoPedagogicoController,
  ],
  providers: [
    // CU-07 (v2): reseñas en la ficha pública y su reporte (A5).
    { provide: RESENAS_PUBLICAS_REPOSITORY, useFactory: (pool: Pool): ResenasPublicasRepository => new ResenasPublicasRepositoryPg(pool), inject: [PG_POOL] },
    { provide: UOW_REPORTES, useFactory: (pool: Pool): UnidadDeTrabajoReportes => new UnidadDeTrabajoReportesPg(pool), inject: [PG_POOL] },
    { provide: VerResenasDeJuego, useFactory: (r: ResenasPublicasRepository): VerResenasDeJuego => new VerResenasDeJuego(r), inject: [RESENAS_PUBLICAS_REPOSITORY] },
    // CU-15 · publicar y editar la reseña verificada.
    { provide: RESENAS_VERIFICADAS_REPOSITORY, useFactory: (pool: Pool): ResenasVerificadasRepository => new ResenasVerificadasRepositoryPg(pool), inject: [PG_POOL] },
    { provide: UOW_RESENA_VERIFICADA, useFactory: (pool: Pool): UnidadDeTrabajoResenaVerificada => new UnidadDeTrabajoResenaVerificadaPg(pool), inject: [PG_POOL] },
    { provide: VerFormularioResena, useFactory: (r: ResenasVerificadasRepository): VerFormularioResena => new VerFormularioResena(r), inject: [RESENAS_VERIFICADAS_REPOSITORY] },
    { provide: PublicarResenaVerificada, useFactory: (u: UnidadDeTrabajoResenaVerificada): PublicarResenaVerificada => new PublicarResenaVerificada(u), inject: [UOW_RESENA_VERIFICADA] },
    { provide: EditarMiResena, useFactory: (u: UnidadDeTrabajoResenaVerificada): EditarMiResena => new EditarMiResena(u), inject: [UOW_RESENA_VERIFICADA] },
    { provide: ReportarResena, useFactory: (u: UnidadDeTrabajoReportes): ReportarResena => new ReportarResena(u), inject: [UOW_REPORTES] },
    // CU-35 (v2): moderación de reseñas pedagógicas.
    { provide: UOW_MODERACION, useFactory: (pool: Pool): UnidadDeTrabajoModeracion => new UnidadDeTrabajoModeracionPg(pool), inject: [PG_POOL] },
    { provide: VerBandejaResenas, useFactory: (uow: UnidadDeTrabajoModeracion): VerBandejaResenas => new VerBandejaResenas(uow), inject: [UOW_MODERACION] },
    { provide: VerResenaAdmin, useFactory: (uow: UnidadDeTrabajoModeracion): VerResenaAdmin => new VerResenaAdmin(uow), inject: [UOW_MODERACION] },
    { provide: PublicarResena, useFactory: (uow: UnidadDeTrabajoModeracion): PublicarResena => new PublicarResena(uow), inject: [UOW_MODERACION] },
    { provide: OcultarResena, useFactory: (uow: UnidadDeTrabajoModeracion): OcultarResena => new OcultarResena(uow), inject: [UOW_MODERACION] },
    { provide: CambiarAvalResena, useFactory: (uow: UnidadDeTrabajoModeracion): CambiarAvalResena => new CambiarAvalResena(uow), inject: [UOW_MODERACION] },
    {
      provide: CATALOGO_PEDAGOGICO_REPOSITORY,
      useFactory: (pool: Pool): CatalogoPedagogicoRepository => new CatalogoPedagogicoRepositoryPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: VerCatalogoPedagogico,
      useFactory: (repo: CatalogoPedagogicoRepository): VerCatalogoPedagogico => new VerCatalogoPedagogico(repo),
      inject: [CATALOGO_PEDAGOGICO_REPOSITORY],
    },
  ],
})
export class ComunidadModule {}
