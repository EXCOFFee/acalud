export interface TramoDescuento {
  cantidad_minima: number;
  descuento_pct: number;
}

/**
 * Datos de un juego que el servidor lee de `products` para validar y cotizar (CU-10 paso 4,
 * RN-10.5: el cliente nunca manda precios). `stock_actual` es el stock comercial: en la base se
 * llama `products.stock` (decisión V43: no se renombra a `retail_stock`; los ejemplares en
 * comodato viven en `physical_copies` y nunca se cuentan acá, RN-10.4).
 */
export interface DatosJuego {
  juego_id: string;
  nombre: string;
  precio_lista: number;
  stock_actual: number;
  tramos: TramoDescuento[];
  /** Juego activo y, si tiene editorial, editorial activa (V42, coherente con CU-07/CU-09). */
  activo?: boolean;
  imagen_url?: string | null;
  editorial?: string | null;
}

/** Línea del carrito + datos del juego necesarios para el cálculo server-side (CU-10). */
export interface LineaConJuego extends DatosJuego {
  cantidad: number;
}

export interface LineaCarritoView {
  juego_id: string;
  nombre: string;
  imagen_url: string | null;
  editorial: string | null;
  cantidad: number;
  precio_lista: number;
  descuento_pct: number;
  precio_unitario: number;
  /** precio_lista × cantidad, antes del descuento por volumen. */
  subtotal_bruto: number;
  subtotal: number;
  /** Lo que se ahorra la línea por volumen (subtotal_bruto − subtotal). */
  ahorro: number;
  stock_disponible: number;
  /** Activo y con stock suficiente para la cantidad de la línea. */
  disponible: boolean;
  /** Regla de volumen del juego (RN-10.1), o null si no tiene. */
  umbral_volumen: number | null;
  descuento_volumen_pct: number | null;
  /** Unidades que faltan para activar el descuento; null si ya aplica o no hay regla. */
  unidades_para_descuento: number | null;
  /** Paso 8: "Agregá [N] unidades más de este juego para obtener [X]% de descuento por volumen". */
  aviso_volumen: string | null;
}

export interface CarritoView {
  lineas: LineaCarritoView[];
  /** Suma de subtotales brutos (paso 8: "Subtotal"). */
  subtotal: number;
  /** Suma de descuentos por volumen (paso 8: "Descuentos por volumen aplicados"). */
  descuento_total: number;
  /** Total parcial de productos, sin envío (CU-11). */
  total: number;
  /** Alias de `descuento_total`, que ya usaban la web y el checkout. */
  ahorro_total: number;
  /** Unidades totales, para el contador del ícono del carrito (paso 9). */
  cantidad_items: number;
  contexto: string | null;
}

/** Operación sobre una línea: A1 (agregar sumando) o A4 (fijar la cantidad; 0 = quitar). */
export interface OperacionCarrito {
  tipo: 'agregar' | 'fijar';
  producto_id: string;
  cantidad: number;
}
