import type {
  InstitucionVinculada,
  OpcionCatalogo,
  PerfilPedagogico,
  PerfilPedagogicoRepository,
} from '../domain/ports/perfil-pedagogico.repository';

export interface VistaPerfilPedagogico {
  perfil: PerfilPedagogico;
  catalogo: { niveles: OpcionCatalogo[]; materias: OpcionCatalogo[] };
  instituciones: InstitucionVinculada[];
}

/**
 * CU-05 pasos 2 a 4 · Lo que necesita la pantalla "Mi perfil": los datos de la cuenta, las elecciones
 * actuales, los catálogos completos y las membresías (solo lectura). Siempre del usuario autenticado.
 */
export class VerPerfilPedagogico {
  constructor(private readonly perfiles: PerfilPedagogicoRepository) {}

  async ejecutar(cuentaId: string): Promise<VistaPerfilPedagogico | null> {
    const perfil = await this.perfiles.perfil(cuentaId);
    if (perfil === null) return null;
    const [catalogo, instituciones] = await Promise.all([this.perfiles.catalogo(), this.perfiles.instituciones(cuentaId)]);
    return { perfil, catalogo, instituciones };
  }
}
