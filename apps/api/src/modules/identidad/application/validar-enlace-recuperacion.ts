import { TokenInvalido } from '../domain/errores';
import type { GeneradorTokenOpaco, Reloj } from '../domain/ports/servicios';
import type { UnidadDeTrabajo } from '../domain/ports/unidad-de-trabajo';

/**
 * CU-04 paso 9 · Al abrir el enlace se comprueba, sin consumirlo, que exista, esté vigente, no esté
 * usado y que la cuenta siga activa. Si no, `TokenInvalido` (A3) y la pantalla ofrece pedir otro.
 */
export class ValidarEnlaceRecuperacion {
  constructor(
    private readonly uow: UnidadDeTrabajo,
    private readonly generador: GeneradorTokenOpaco,
    private readonly reloj: Reloj,
  ) {}

  async ejecutar(tokenOpaco: string): Promise<void> {
    await this.uow.transaccion(async (repos) => {
      const token = await repos.tokens.buscarVigentePorHash(
        this.generador.hashDe(tokenOpaco),
        'recuperacion_password',
        this.reloj.ahora(),
      );
      if (token === null) throw new TokenInvalido();
      const cuenta = await repos.cuentas.buscarPorId(token.cuentaId);
      if (cuenta === null || !cuenta.activa) throw new TokenInvalido();
    });
  }
}
