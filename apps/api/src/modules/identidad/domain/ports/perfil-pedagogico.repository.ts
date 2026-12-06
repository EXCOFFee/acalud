import type { DatosPerfilPedagogico } from '../perfil-pedagogico';

export interface PerfilPedagogico {
  nombreCompleto: string;
  email: string;
  emailVerificado: boolean;
  /** ids de `levels` / `subjects` elegidos (teacher_profile_levels / teacher_profile_subjects). */
  niveles: string[];
  materias: string[];
  notifyOffers: boolean;
}

export interface OpcionCatalogo {
  id: string;
  nombre: string;
}

/** CU-05 bloque 3: membresías de solo lectura. */
export interface InstitucionVinculada {
  id: string;
  nombre: string;
  rol: 'encargado' | 'docente';
  estado: 'active' | 'invited';
}

export interface PerfilPedagogicoRepository {
  perfil(cuentaId: string): Promise<PerfilPedagogico | null>;
  /** Catálogos maestros completos, en el orden en que se muestran. */
  catalogo(): Promise<{ niveles: OpcionCatalogo[]; materias: OpcionCatalogo[] }>;
  instituciones(cuentaId: string): Promise<InstitucionVinculada[]>;
  /** De los ids dados, los que NO existen en el catálogo (A4). */
  inexistentes(tipo: 'niveles' | 'materias', ids: string[]): Promise<string[]>;
  /** users.full_name, upsert de teacher_profiles y sincronización de las dos tablas puente. */
  guardar(cuentaId: string, datos: DatosPerfilPedagogico): Promise<void>;
}

export const PERFIL_PEDAGOGICO_REPOSITORY = Symbol('PerfilPedagogicoRepository');
