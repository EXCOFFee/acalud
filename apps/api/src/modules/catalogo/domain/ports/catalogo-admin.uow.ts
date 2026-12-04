import type { CategoriasAdminRepository } from './categorias-admin.repository';
import type { DemosAdminRepository } from './demos-admin.repository';
import type { ProductosAdminRepository } from './productos-admin.repository';
import type { RecursosAdminRepository } from './recursos-admin.repository';
import type { EditorialesAdminRepository } from './editoriales-admin.repository';
import type { TaxonomiaAdminRepository } from './taxonomia-admin.repository';
import type { PaquetesAdminRepository } from './paquetes-admin.repository';
import type { InventarioAdminRepository } from './inventario-admin.repository';

/** Acciones v2 de CU-30 (patrón `<entidad>_<verbo>`, como product_created del CU). */
export type AccionAuditoriaV2 =
  | 'product_created'
  | 'product_updated'
  | 'product_deactivated'
  | 'editorial_created'
  | 'editorial_updated'
  | 'subject_created'
  | 'subject_updated'
  | 'soft_skill_created'
  | 'soft_skill_updated'
  | 'subject_deleted'
  | 'soft_skill_deleted'
  | 'package_created'
  | 'package_updated'
  // CU-31 (v2).
  | 'supplier_purchase_ordered'
  | 'supplier_purchase_received'
  | 'supplier_purchase_cancelled'
  | 'inventory_reallocated_to_comodato'
  | 'inventory_reallocated_to_retail'
  | 'physical_copy_retired';

/** Nombres de tabla v2 (entity_name de los CU). */
export type EntidadAuditoriaV2 = 'products' | 'editorial_partners' | 'subjects' | 'soft_skills' | 'ludoteca_packages' | 'supplier_purchases' | 'physical_copies';

/** Auditoría propia del BC (RN-002/RNF-002, CU-19). Cada contexto declara la suya: ADR-002. */
export interface AuditoriaCatalogo {
  registrar(evento: {
    /**
     * `audit_log.action`: CU-19 la enumera taxativamente como create/update/delete;
     * `reactivate` es F2 (inverso de la baja lógica, gap del CU no cubierto en la especificación).
     */
    tipo: 'create' | 'update' | 'delete' | 'reactivate' | AccionAuditoriaV2;
    sujetoTipo: 'product' | 'category' | 'demo' | 'resource' | EntidadAuditoriaV2;
    /** v2 (audit_logs.module): el Backoffice registra 'backoffice' (CU-30). */
    modulo?: 'backoffice';
    sujetoId: string;
    actorId: string;
    datos?: Record<string, unknown>;
  }): Promise<void>;
}

export interface ReposCatalogoAdmin {
  productos: ProductosAdminRepository;
  categorias: CategoriasAdminRepository;
  demos: DemosAdminRepository;
  recursos: RecursosAdminRepository;
  editoriales: EditorialesAdminRepository;
  taxonomia: TaxonomiaAdminRepository;
  paquetes: PaquetesAdminRepository;
  inventario: InventarioAdminRepository;
  auditoria: AuditoriaCatalogo;
}

/** Unit of Work del ABM de catálogo: commit total o rollback total (ADR-002). */
export interface UnidadDeTrabajoCatalogoAdmin {
  transaccion<T>(fn: (repos: ReposCatalogoAdmin) => Promise<T>): Promise<T>;
}

export const UOW_CATALOGO_ADMIN = Symbol('UnidadDeTrabajoCatalogoAdmin');
