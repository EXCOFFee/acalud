import { Capacitor } from '@capacitor/core';
import { ES_MOVIL } from '@/lib/plataforma';

/**
 * RNFM-02 / CU-02 A8 / CU-03 A6 (V100) · Dónde vive el token opaco de la sesión.
 *
 *  - Web: nunca se guarda (V72). La sesión viaja en la cookie HttpOnly.
 *  - APK nativa: Android Keystore, vía @aparajita/capacitor-secure-storage (AES-GCM con una clave
 *    generada y custodiada por el Keystore). Prohibido localStorage o @capacitor/preferences.
 *  - Build móvil abierto en un navegador (pruebas E2E): localStorage, porque ahí no hay Keystore.
 *
 * Se lee una sola vez y queda en memoria; las escrituras actualizan primero la memoria, así una
 * falla del almacenamiento nunca deja una sesión "fantasma" activa en la pantalla.
 */

const CLAVE = 'acalud_token';

function esNativo(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Transporte Bearer: APK nativa y todo el build móvil (con `cliente: 'apk'` no hay cookie, V96). */
export const usaBearer = (): boolean => ES_MOVIL || esNativo();

let enMemoria: string | null = null;
let carga: Promise<string | null> | null = null;

async function almacen() {
  const { SecureStorage } = await import('@aparajita/capacitor-secure-storage');
  return SecureStorage;
}

function borrarDeLocalStorage(): void {
  try {
    localStorage.removeItem(CLAVE);
  } catch {
    /* sin localStorage */
  }
}

async function leerPersistido(): Promise<string | null> {
  if (esNativo()) {
    borrarDeLocalStorage(); // versiones anteriores de la APK lo dejaban acá en texto plano
    try {
      const valor = await (await almacen()).get(CLAVE);
      return typeof valor === 'string' && valor !== '' ? valor : null;
    } catch {
      // Clave del Keystore inválida (por ejemplo, tras restaurar un respaldo): se descarta y se pide ingresar.
      await borrarPersistido();
      return null;
    }
  }
  try {
    return localStorage.getItem(CLAVE);
  } catch {
    return null;
  }
}

async function borrarPersistido(): Promise<void> {
  if (esNativo()) {
    try {
      await (await almacen()).remove(CLAVE);
    } catch {
      /* ya no estaba */
    }
    return;
  }
  borrarDeLocalStorage();
}

/** Token vigente, o null (siempre null en la web). */
export async function tokenActual(): Promise<string | null> {
  if (!usaBearer()) return null;
  if (enMemoria !== null) return enMemoria;
  carga ??= leerPersistido().then((t) => {
    enMemoria ??= t;
    return enMemoria;
  });
  return carga;
}

/** Guarda (o borra, con null) el token. No hace nada en la web. */
export async function guardarTokenSesion(token: string | null): Promise<void> {
  if (!usaBearer()) return;
  enMemoria = token;
  carga = Promise.resolve(token);
  if (token === null) {
    await borrarPersistido();
    return;
  }
  if (esNativo()) {
    try {
      await (await almacen()).set(CLAVE, token);
    } catch {
      // Sin Keystore utilizable: la sesión sigue solo en memoria hasta cerrar la app (nunca en texto plano).
    }
    return;
  }
  try {
    localStorage.setItem(CLAVE, token);
  } catch {
    /* sin localStorage */
  }
}

/** Agrega el Bearer a los headers, si corresponde, y devuelve el token enviado. */
export async function conBearer(headers: Record<string, string>): Promise<string | null> {
  const token = await tokenActual();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return token;
}

/**
 * CU-03 A6 (V100) · Un 401 con token significa que la sesión ya no existe en el servidor (vencida,
 * revocada o cerrada en otro lado): se purga del dispositivo para no seguir enviándola.
 */
export async function trasRespuesta(status: number, tokenEnviado: string | null): Promise<void> {
  // Solo si sigue siendo el mismo: un 401 tardío no borra una sesión abierta después.
  if (status === 401 && tokenEnviado !== null && (await tokenActual()) === tokenEnviado) await guardarTokenSesion(null);
}
