import { DatosPerfilInvalidos } from '../domain/errores';
import { type ErrorCampoPerfil, validarPerfilPedagogico } from '../domain/perfil-pedagogico';
import type { PerfilPedagogico } from '../domain/ports/perfil-pedagogico.repository';
import type { UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';

export interface ActualizarPerfilPedagogicoInput {
  cuentaId: string;
  nombre_completo?: unknown;
  niveles?: unknown;
  materias?: unknown;
  notify_offers?: unknown;
  ip?: string | null;
}

const diferencia = (antes: string[], despues: string[]) => ({
  agregados: despues.filter((x) => !antes.includes(x)),
  quitados: antes.filter((x) => !despues.includes(x)),
});

/**
 * CU-05 (v2) · Actualizar Perfil Pedagógico (pasos 6 a 9).
 *
 *  - Valida nombre (3 a 150) y que cada nivel/materia exista (A4); un error no guarda nada.
 *  - Una transacción (RNF-03): `users.full_name`, upsert de `teacher_profiles` (A2: primera vez),
 *    sincronización exacta de niveles y materias (A3: vaciar es válido) y auditoría
 *    `teacher_profile_updated` con el resumen del cambio.
 *  - Nunca toca correo, contraseña, rol ni estado de la cuenta (RN-05.2): ni siquiera los recibe.
 *  - La cuenta sale siempre de la sesión: nadie edita el perfil de otro (RNF-02).
 */
export class ActualizarPerfilPedagogico {
  constructor(private readonly uow: UnidadDeTrabajo) {}

  async ejecutar(input: ActualizarPerfilPedagogicoInput): Promise<PerfilPedagogico> {
    const validado = validarPerfilPedagogico(input);
    if (!validado.ok) throw new DatosPerfilInvalidos(validado.errores);
    const datos = validado.datos;

    return this.uow.transaccion(async (repos) => {
      const antes = await repos.perfiles.perfil(input.cuentaId);
      if (antes === null) throw new Error('Cuenta no encontrada');

      const errores: ErrorCampoPerfil[] = [];
      if ((await repos.perfiles.inexistentes('niveles', datos.niveles)).length > 0) {
        errores.push({ campo: 'niveles', mensaje: 'Alguna de las etapas educativas elegidas ya no está disponible. Revisá la lista actualizada.' });
      }
      if ((await repos.perfiles.inexistentes('materias', datos.materias)).length > 0) {
        errores.push({ campo: 'materias', mensaje: 'Alguna de las materias elegidas ya no está disponible. Revisá la lista actualizada.' });
      }
      if (errores.length > 0) throw new DatosPerfilInvalidos(errores);

      await repos.perfiles.guardar(input.cuentaId, datos);
      await repos.auditoria.registrar({
        tipo: 'teacher_profile_updated',
        sujetoTipo: 'teacher_profiles',
        sujetoId: input.cuentaId,
        actorId: input.cuentaId,
        modulo: 'auth',
        datos: {
          nombre_modificado: antes.nombreCompleto !== datos.nombreCompleto,
          niveles: diferencia(antes.niveles, datos.niveles),
          materias: diferencia(antes.materias, datos.materias),
          notify_offers: { de: antes.notifyOffers, a: datos.notifyOffers },
        },
        ip: input.ip ?? null,
      });

      const despues = await repos.perfiles.perfil(input.cuentaId);
      if (despues === null) throw new Error('Cuenta no encontrada');
      return despues;
    });
  }
}
