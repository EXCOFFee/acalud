/** CU-30 A2 (v2) · Editorial aliada (o marca propia de Acalud) vista desde el Backoffice. */
export interface EditorialAdmin {
  id: string;
  nombre: string;
  slug: string;
  descripcion: string | null;
  logoUrl: string | null;
  /** Interno: nunca sale en la API pública (CU-08 RN-08.2). */
  emailContacto: string | null;
  /** Interno: nunca sale en la API pública (CU-08 RN-08.2). */
  margenMayoristaPct: number | null;
  marcaPropia: boolean;
  activa: boolean;
  /** A2 "desactivación segura": títulos publicados de esta editorial. */
  productosActivos: number;
}

export interface DatosEditorial {
  nombre: string;
  slug: string;
  descripcion: string;
  logoUrl: string | null;
  emailContacto: string | null;
  margenMayoristaPct: number | null;
  marcaPropia: boolean;
  activa: boolean;
}
