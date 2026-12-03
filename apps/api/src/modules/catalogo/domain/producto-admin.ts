/**
 * CU-30 (v2) · Producto (juego físico) visto desde el Backoffice.
 * Columnas v1 que se mantienen hasta reescribir el catálogo público (CU-07/10): name (title),
 * price (retail_price), stock (retail_stock). El stock NO se edita acá (RN-30.2: va por CU-31).
 */
export interface DatosProducto {
  editorialId: string;
  sku: string;
  titulo: string;
  descripcion: string;
  imagenUrl: string | null;
  // Curaduría pedagógica
  resumenPedagogico: string;
  notasContinuidad: string | null;
  tutorialUrl: string | null;
  nivelesIds: string[];
  materiasIds: string[];
  habilidadesIds: string[];
  // Ficha técnica y logística
  edadMinima: number;
  edadMaxima: number | null;
  jugadoresMin: number;
  jugadoresMax: number;
  duracionMinutos: number;
  pesoGramos: number;
  largoCm: number | null;
  anchoCm: number | null;
  altoCm: number | null;
  // Precio y descuento por volumen B2C (RN-30.1)
  precio: number;
  umbralMayorista: number | null;
  descuentoMayoristaPct: number | null;
  activo: boolean;
}

export interface ProductoAdmin extends DatosProducto {
  id: string;
  editorialNombre: string | null;
  /** Solo lectura (RN-30.2). */
  stock: number;
  creadoEn: Date;
  actualizadoEn: Date;
}
