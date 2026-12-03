/** CU-30 A4 (v2) · Paquetes base orientativos de ludoteca B2B (ludoteca_packages). */
export interface ItemPaquete {
  productoId: string;
  productoNombre: string;
  cantidad: number;
}

export interface PaqueteAdmin {
  id: string;
  nombre: string;
  descripcion: string;
  nivelId: string;
  nivelNombre: string;
  precioMensual: number;
  precioAnual: number;
  jornadasIncluidas: number;
  activo: boolean;
  items: ItemPaquete[];
}

export interface DatosPaquete {
  nombre: string;
  descripcion: string;
  nivelId: string;
  precioMensual: number;
  precioAnual: number;
  jornadasIncluidas: number;
  activo: boolean;
  items: { productoId: string; cantidad: number }[];
}

export interface PaquetesAdminRepository {
  listar(): Promise<PaqueteAdmin[]>;
  buscar(id: string): Promise<PaqueteAdmin | null>;
  /** Cuántos de esos productos existen y están activos. */
  contarProductosActivos(ids: string[]): Promise<number>;
  /** Lanza NombrePaqueteDuplicado / NivelNoB2bParaPaquete. */
  crear(d: DatosPaquete): Promise<string>;
  /** false si no existe. Mismos errores que crear. */
  actualizar(id: string, d: DatosPaquete): Promise<boolean>;
  reemplazarItems(id: string, items: DatosPaquete['items']): Promise<void>;
}
