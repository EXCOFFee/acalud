import { Capacitor } from '@capacitor/core';
import type { AccionEjemplar, EjemplarPorCodigo } from '@/lib/api';
import { conEscuela } from '@/lib/escuela-activa';

/**
 * RFM-04 / RNFM-04 (V102) · Escáner de la APK. Usa el plugin oficial @capacitor/barcode-scanner
 * 3.1.5 (la última versión para Capacitor 8): abre su propia pantalla nativa con linterna y botón
 * de cancelar, y pide el permiso de cámara por su cuenta. Lee QR y Code 128 (las dos caras de la
 * etiqueta de V98). Fuera de la APK no hay escáner: queda el ingreso manual del código.
 */

/** Mismo formato que valida la API (V97): letras, números y guiones, de 3 a 60. */
const CODIGO_RE = /^[A-Za-z0-9][A-Za-z0-9-]{2,59}$/;

/** El texto leído (o tipeado) como código de caja; null si no tiene la forma de un asset_code. */
export function normalizarCodigo(texto: string): string | null {
  const codigo = texto.trim().toUpperCase();
  return CODIGO_RE.test(codigo) ? codigo : null;
}

/**
 * Errores del plugin por su `code` (nunca por el texto, que cambia entre versiones): son los de
 * `OSBARCError` en io.ionic.libs:ionbarcode-android 2.1.2.
 *  - 0006: la persona cerró el escáner → no es un error, se vuelve a la pantalla.
 *  - 0007: no dio permiso de cámara → se explica cómo darlo y queda el ingreso manual.
 *  - el resto (0004 general, 0008 parámetros, 0009 / 0010 librerías) → "no se pudo leer".
 */
export type FalloEscaneo = 'cancelado' | 'sin-permiso' | 'fallo';

export function clasificarFallo(error: unknown): FalloEscaneo {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : '';
  if (code === 'OS-PLUG-BARC-0006') return 'cancelado';
  if (code === 'OS-PLUG-BARC-0007') return 'sin-permiso';
  return 'fallo';
}

/** Solo en la APK nativa y con el plugin registrado (`cap sync`). */
export function hayEscaner(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('CapacitorBarcodeScanner');
  } catch {
    return false;
  }
}

export type ResultadoEscaneo = { tipo: 'codigo'; codigo: string } | { tipo: 'ajeno' } | { tipo: 'fallo'; fallo: FalloEscaneo };

/** Abre la cámara y devuelve el código leído. Import dinámico: el plugin no entra al paquete web. */
export async function escanear(): Promise<ResultadoEscaneo> {
  try {
    const { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint, CapacitorBarcodeScannerAndroidScanningLibrary } = await import(
      '@capacitor/barcode-scanner'
    );
    const r = await CapacitorBarcodeScanner.scanBarcode({
      hint: CapacitorBarcodeScannerTypeHint.ALL,
      scanInstructions: 'Apuntá a la etiqueta de la caja',
      cancelButtonAccessibilityLabel: 'Cerrar el escáner',
      torchButtonOnAccessibilityLabel: 'Apagar la linterna',
      torchButtonOffAccessibilityLabel: 'Encender la linterna',
      android: { scanningLibrary: CapacitorBarcodeScannerAndroidScanningLibrary.MLKIT },
    });
    const codigo = normalizarCodigo(r.ScanResult ?? '');
    return codigo ? { tipo: 'codigo', codigo } : { tipo: 'ajeno' };
  } catch (error) {
    return { tipo: 'fallo', fallo: clasificarFallo(error) };
  }
}

/** Texto y destino de cada acción permitida por la API para esa caja. */
export function destinoDeAccion(accion: AccionEjemplar, institucionId: string, r: EjemplarPorCodigo): { texto: string; href: string } {
  const qs = (ruta: string, extra: Record<string, string | null | undefined>): string => {
    const p = new URLSearchParams({ institucion: institucionId });
    for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
    return `${ruta}?${p.toString()}`;
  };
  switch (accion) {
    case 'ver_ficha':
      return { texto: 'Ver la ficha del juego', href: qs('/institucion/ludoteca', { producto: r.producto.id }) };
    case 'prestar':
      return { texto: 'Prestar esta caja', href: qs('/institucion/ludoteca/prestamos', { ejemplar: r.ejemplar?.id }) };
    case 'devolver':
      // CU-24: la pantalla de préstamos abre la devolución del ejemplar con `?devolver=` (igual que la ficha).
      return { texto: 'Registrar la devolución', href: qs('/institucion/ludoteca/prestamos', { devolver: r.ejemplar?.id }) };
    case 'cargar_sesion':
      return { texto: 'Cargar una sesión con este juego', href: qs('/institucion/ludoteca/sesiones/nueva', { prestamo: r.mi_prestamo_id }) };
    case 'reportar':
      return { texto: 'Reportar un problema', href: qs('/institucion/ludoteca/servicios/nueva', { ejemplar: r.ejemplar?.id }) };
  }
}

/** Para volver al escáner con la escuela activa. */
export const rutaEscaner = (institucionId: string | null): string => conEscuela('/app/escanear', institucionId);
