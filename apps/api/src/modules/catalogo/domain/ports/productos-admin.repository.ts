import type { DatosProducto, ProductoAdmin } from '../producto-admin';

/** CU-30 paso 3: búsqueda por título/SKU y filtros por editorial, nivel y estado. */
export interface FiltroProductosAdmin {
  q?: string | undefined;
  editorialId?: string | undefined;
  nivelId?: string | undefined;
  activo?: boolean | undefined;
  pagina: number;
  tamanio: number;
}

/** Fila de la grilla (CU-30 paso 3). */
export interface ProductoAdminResumen {
  id: string;
  sku: string | null;
  titulo: string;
  editorialNombre: string | null;
  precio: number;
  stock: number;
  activo: boolean;
  umbralMayorista: number | null;
  descuentoMayoristaPct: number | null;
}

export interface PaginaProductosAdmin {
  datos: ProductoAdminResumen[];
  total: number;
}

export interface ProductosAdminRepository {
  listar(filtro: FiltroProductosAdmin): Promise<PaginaProductosAdmin>;
  /** Lo usan demos y recursos (Fase 2, todavía activos). */
  existeProducto(id: string): Promise<boolean>;
  buscarPorId(id: string): Promise<ProductoAdmin | null>;
  /** Editorial existente y activa; devuelve si es marca propia (null si no sirve). */
  editorialVigente(editorialId: string): Promise<{ marcaPropia: boolean } | null>;
  /** Cuántos de los ids existen en la tabla de taxonomía indicada. */
  contarExistentes(tabla: 'levels' | 'subjects' | 'soft_skills', ids: string[]): Promise<number>;
  /** Alta: nace con stock 0 (RN-30.2). Lanza SkuDuplicado. */
  crear(datos: DatosProducto, marcaPropia: boolean): Promise<string>;
  /** No toca el stock (RN-30.2). Lanza SkuDuplicado. false si no existe. */
  actualizar(id: string, datos: DatosProducto, marcaPropia: boolean): Promise<boolean>;
  /** Reemplaza las etiquetas pedagógicas del producto. */
  sincronizarEtiquetas(id: string, datos: Pick<DatosProducto, 'nivelesIds' | 'materiasIds' | 'habilidadesIds'>): Promise<void>;
  /** Baja lógica (RN-30.3). false si no existe. */
  cambiarEstado(id: string, activo: boolean): Promise<boolean>;
}
