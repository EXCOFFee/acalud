import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../../platform/db/pg.module';
import { ActualizarPerfilPedagogico } from '../application/actualizar-perfil-pedagogico';
import { CerrarSesion } from '../application/cerrar-sesion';
import { ConfirmarCambioEmail } from '../application/confirmar-cambio-email';
import { CancelarCambioCorreo, ReenviarCambioCorreo, VerCambioCorreo } from '../application/gestionar-cambio-correo';
import { IniciarSesion } from '../application/iniciar-sesion';
import { ReenviarVerificacion } from '../application/reenviar-verificacion';
import { RegistrarUsuario } from '../application/registrar-usuario';
import { RestablecerContrasena } from '../application/restablecer-contrasena';
import { SolicitarCambioEmail } from '../application/solicitar-cambio-email';
import { SolicitarRecuperacion } from '../application/solicitar-recuperacion';
import { ValidarEnlaceRecuperacion } from '../application/validar-enlace-recuperacion';
import { VerificarEmail } from '../application/verificar-email';
import { VerPerfilPedagogico } from '../application/ver-perfil-pedagogico';
import {
  CUENTA_REPOSITORY,
  type CuentaRepository,
  INTENTOS_LOGIN_REPOSITORY,
  type IntentosLoginRepository,
} from '../domain/ports/cuenta.repository';
import {
  PERFIL_PEDAGOGICO_REPOSITORY,
  type PerfilPedagogicoRepository,
} from '../domain/ports/perfil-pedagogico.repository';
import { SESION_REPOSITORY, type SesionRepository } from '../domain/ports/sesion.repository';
import {
  GENERADOR_TOKEN,
  type GeneradorTokenOpaco,
  HASHER,
  type HasherContrasena,
  RELOJ,
  type Reloj,
  VERIFICADOR_FILTRADA,
  type VerificadorContrasenaFiltrada,
} from '../domain/ports/servicios';
import { UNIDAD_DE_TRABAJO, type UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';
import { Argon2Hasher } from './adapters/argon2.hasher';
import { VerificadorFiltradaListaLocal } from './adapters/contrasena-filtrada.lista-local';
import { RelojSistema } from './adapters/reloj.sistema';
import { GeneradorTokenCrypto } from './adapters/token-opaco.crypto';
import { CuentaRepositoryPg } from './persistencia/cuenta.repository.pg';
import { IntentosLoginRepositoryPg } from './persistencia/intentos-login.repository.pg';
import { AuthController } from './http/auth.controller';
import { MeController } from './http/me.controller';
import { PerfilPedagogicoRepositoryPg } from './persistencia/perfil-pedagogico.repository.pg';
import { SesionRepositoryPg } from './persistencia/sesion.repository.pg';
import { UnidadDeTrabajoPg } from './persistencia/unidad-de-trabajo.pg';

/**
 * BC1 · Identidad y Acceso. Cablea los puertos del dominio con sus adapters (argon2, tokens
 * opacos, lista de filtradas, PG) y expone la auth (registro/login/logout) + /me. Las clases de
 * dominio y aplicación son framework-agnósticas: acá se instancian por `useFactory`.
 */
@Module({
  controllers: [AuthController, MeController],
  providers: [
    { provide: HASHER, useClass: Argon2Hasher },
    { provide: GENERADOR_TOKEN, useClass: GeneradorTokenCrypto },
    { provide: VERIFICADOR_FILTRADA, useClass: VerificadorFiltradaListaLocal },
    { provide: RELOJ, useClass: RelojSistema },
    {
      provide: UNIDAD_DE_TRABAJO,
      useFactory: (pool: Pool): UnidadDeTrabajo => new UnidadDeTrabajoPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: SESION_REPOSITORY,
      useFactory: (pool: Pool): SesionRepository => new SesionRepositoryPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: CUENTA_REPOSITORY,
      useFactory: (pool: Pool): CuentaRepository => new CuentaRepositoryPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: ReenviarVerificacion,
      useFactory: (uow: UnidadDeTrabajo, gen: GeneradorTokenOpaco, reloj: Reloj): ReenviarVerificacion =>
        new ReenviarVerificacion(uow, gen, reloj),
      inject: [UNIDAD_DE_TRABAJO, GENERADOR_TOKEN, RELOJ],
    },
    {
      provide: RegistrarUsuario,
      useFactory: (
        uow: UnidadDeTrabajo,
        hasher: HasherContrasena,
        gen: GeneradorTokenOpaco,
        filtrada: VerificadorContrasenaFiltrada,
        reloj: Reloj,
      ): RegistrarUsuario => new RegistrarUsuario(uow, hasher, gen, filtrada, reloj),
      inject: [UNIDAD_DE_TRABAJO, HASHER, GENERADOR_TOKEN, VERIFICADOR_FILTRADA, RELOJ],
    },
    {
      provide: INTENTOS_LOGIN_REPOSITORY,
      useFactory: (pool: Pool): IntentosLoginRepository => new IntentosLoginRepositoryPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: IniciarSesion,
      useFactory: (
        cuentas: CuentaRepository,
        intentos: IntentosLoginRepository,
        uow: UnidadDeTrabajo,
        hasher: HasherContrasena,
        gen: GeneradorTokenOpaco,
        reloj: Reloj,
      ): IniciarSesion => new IniciarSesion(cuentas, intentos, uow, hasher, gen, reloj),
      inject: [
        CUENTA_REPOSITORY,
        INTENTOS_LOGIN_REPOSITORY,
        UNIDAD_DE_TRABAJO,
        HASHER,
        GENERADOR_TOKEN,
        RELOJ,
      ],
    },
    {
      provide: CerrarSesion,
      useFactory: (uow: UnidadDeTrabajo, gen: GeneradorTokenOpaco, reloj: Reloj): CerrarSesion =>
        new CerrarSesion(uow, gen, reloj),
      inject: [UNIDAD_DE_TRABAJO, GENERADOR_TOKEN, RELOJ],
    },
    {
      provide: VerificarEmail,
      useFactory: (uow: UnidadDeTrabajo, gen: GeneradorTokenOpaco, reloj: Reloj): VerificarEmail =>
        new VerificarEmail(uow, gen, reloj),
      inject: [UNIDAD_DE_TRABAJO, GENERADOR_TOKEN, RELOJ],
    },
    {
      provide: SolicitarRecuperacion,
      useFactory: (
        uow: UnidadDeTrabajo,
        gen: GeneradorTokenOpaco,
        reloj: Reloj,
      ): SolicitarRecuperacion => new SolicitarRecuperacion(uow, gen, reloj),
      inject: [UNIDAD_DE_TRABAJO, GENERADOR_TOKEN, RELOJ],
    },
    {
      provide: RestablecerContrasena,
      useFactory: (
        uow: UnidadDeTrabajo,
        hasher: HasherContrasena,
        gen: GeneradorTokenOpaco,
        filtrada: VerificadorContrasenaFiltrada,
        reloj: Reloj,
      ): RestablecerContrasena => new RestablecerContrasena(uow, hasher, gen, filtrada, reloj),
      inject: [UNIDAD_DE_TRABAJO, HASHER, GENERADOR_TOKEN, VERIFICADOR_FILTRADA, RELOJ],
    },
    {
      provide: ValidarEnlaceRecuperacion,
      useFactory: (uow: UnidadDeTrabajo, gen: GeneradorTokenOpaco, reloj: Reloj): ValidarEnlaceRecuperacion =>
        new ValidarEnlaceRecuperacion(uow, gen, reloj),
      inject: [UNIDAD_DE_TRABAJO, GENERADOR_TOKEN, RELOJ],
    },
    {
      provide: PERFIL_PEDAGOGICO_REPOSITORY,
      useFactory: (pool: Pool): PerfilPedagogicoRepository => new PerfilPedagogicoRepositoryPg(pool),
      inject: [PG_POOL],
    },
    {
      provide: VerPerfilPedagogico,
      useFactory: (perfiles: PerfilPedagogicoRepository): VerPerfilPedagogico => new VerPerfilPedagogico(perfiles),
      inject: [PERFIL_PEDAGOGICO_REPOSITORY],
    },
    {
      provide: ActualizarPerfilPedagogico,
      useFactory: (uow: UnidadDeTrabajo): ActualizarPerfilPedagogico => new ActualizarPerfilPedagogico(uow),
      inject: [UNIDAD_DE_TRABAJO],
    },
    {
      provide: SolicitarCambioEmail,
      useFactory: (uow: UnidadDeTrabajo, hasher: HasherContrasena, gen: GeneradorTokenOpaco, reloj: Reloj): SolicitarCambioEmail =>
        new SolicitarCambioEmail(uow, hasher, gen, reloj),
      inject: [UNIDAD_DE_TRABAJO, HASHER, GENERADOR_TOKEN, RELOJ],
    },
    {
      provide: VerCambioCorreo,
      useFactory: (uow: UnidadDeTrabajo, reloj: Reloj): VerCambioCorreo => new VerCambioCorreo(uow, reloj),
      inject: [UNIDAD_DE_TRABAJO, RELOJ],
    },
    {
      provide: ReenviarCambioCorreo,
      useFactory: (uow: UnidadDeTrabajo, gen: GeneradorTokenOpaco, reloj: Reloj): ReenviarCambioCorreo =>
        new ReenviarCambioCorreo(uow, gen, reloj),
      inject: [UNIDAD_DE_TRABAJO, GENERADOR_TOKEN, RELOJ],
    },
    {
      provide: CancelarCambioCorreo,
      useFactory: (uow: UnidadDeTrabajo): CancelarCambioCorreo => new CancelarCambioCorreo(uow),
      inject: [UNIDAD_DE_TRABAJO],
    },
    {
      provide: ConfirmarCambioEmail,
      useFactory: (uow: UnidadDeTrabajo, gen: GeneradorTokenOpaco, reloj: Reloj): ConfirmarCambioEmail =>
        new ConfirmarCambioEmail(uow, gen, reloj),
      inject: [UNIDAD_DE_TRABAJO, GENERADOR_TOKEN, RELOJ],
    },
  ],
})
export class IdentidadModule {}
