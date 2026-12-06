import type { GeneradorTokenOpaco, Reloj } from '../domain/ports/servicios';
import type { UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';

export interface SesionCerrada {
  /** `true` si ya no había una sesión vigente (expirada o cerrada antes): el cliente lo informa (A2). */
  yaCerrada: boolean;
}

/**
 * CU-03 (v2) · Cerrar sesión.
 *
 *  - Revocación real del lado servidor (RN-03.3): se borra la sesión del store único (ADR-004),
 *    así que cookie y Bearer dejan de valer a la vez.
 *  - Auditoría (RNF-06): `user_logged_out` solo cuando había una sesión que cerrar, en la misma
 *    transacción que la revocación.
 *  - Idempotente (A2): sin sesión vigente no falla ni audita; avisa con `yaCerrada`.
 *  - El carrito de la cuenta (`carts`/`cart_items`) no se toca (RN-03.2).
 */
export class CerrarSesion {
  constructor(
    private readonly uow: UnidadDeTrabajo,
    private readonly generador: GeneradorTokenOpaco,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(tokenOpaco: string, ip: string | null): Promise<SesionCerrada> {
    const tokenHash = this.generador.hashDe(tokenOpaco);
    const ahora = this.reloj.ahora();
    return this.uow.transaccion(async (repos) => {
      const cuentaId = await repos.sesiones.revocarPorTokenHash(tokenHash, ahora);
      if (cuentaId === null) return { yaCerrada: true };
      await repos.auditoria.registrar({
        tipo: 'user_logged_out',
        sujetoTipo: 'users',
        sujetoId: cuentaId,
        actorId: cuentaId,
        modulo: 'auth',
        datos: {},
        ip,
      });
      return { yaCerrada: false };
    });
  }
}
