/**
 * CU-11 RN-11.1: peso y medidas de los productos, insumo del cálculo de envío; se leen solo de la
 * base. Vive en `compras` (no se importa `catalogo`: la regla de fronteras prohíbe cruzar módulos)
 * con SQL directo sobre `products`.
 */
export interface DatosEnvioProducto {
  /** Juego activo y, si tiene editorial, editorial activa (coherente con CU-07/CU-10). */
  activo: boolean;
  /** Gramos; `null` si no está cargado. */
  pesoGramos: number | null;
  largoCm: number | null;
  anchoCm: number | null;
  altoCm: number | null;
}

export interface EnvioRepository {
  /** Datos por producto; un id inexistente no aparece en el mapa. */
  obtenerDatos(productoIds: string[]): Promise<Map<string, DatosEnvioProducto>>;
}

export const ENVIO_REPOSITORY = Symbol('EnvioRepository');
