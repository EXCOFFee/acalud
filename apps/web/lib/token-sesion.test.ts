import { beforeEach, describe, expect, it, vi } from 'vitest';

// RNFM-02 / CU-03 A6 (V100) · dónde vive el token y cuándo se purga. Capacitor y el plugin del
// Keystore se simulan: acá se prueba la lógica, no el almacenamiento nativo.

const nativo = { valor: true };
const keystore = new Map<string, string>();
const falla = { get: false, set: false };

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => nativo.valor } }));
vi.mock('@aparajita/capacitor-secure-storage', () => {
  const metodos: Record<string, (...a: never[]) => Promise<unknown>> = {
    get: async (k: string) => {
      if (falla.get) throw new Error('clave del Keystore inválida');
      return keystore.get(k) ?? null;
    },
    set: async (k: string, v: string) => {
      if (falla.set) throw new Error('Keystore no disponible');
      keystore.set(k, v);
    },
    remove: async (k: string) => keystore.delete(k),
  };
  // V125: como el `registerPlugin` real de Capacitor, el plugin es un Proxy que devuelve un método
  // para CUALQUIER propiedad, también `then`. Un `then` así nunca llama a resolve: si el código
  // devuelve el plugin desde una función async, la promesa queda colgada para siempre.
  const SecureStorage = new Proxy(
    {},
    { get: (_, prop: string) => metodos[prop] ?? (async () => Promise.reject(new Error(`SecureStorage.${prop}() no implementado`))) },
  );
  return { SecureStorage };
});

const local = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => local.get(k) ?? null,
  setItem: (k: string, v: string) => void local.set(k, v),
  removeItem: (k: string) => void local.delete(k),
});

/** Módulo nuevo en cada prueba: la caché en memoria es estado del módulo. */
const cargar = () => import('./token-sesion');

beforeEach(() => {
  vi.resetModules();
  keystore.clear();
  local.clear();
  nativo.valor = true;
  falla.get = false;
  falla.set = false;
});

describe('APK nativa: Android Keystore', () => {
  it('guarda en el Keystore y nunca en localStorage', async () => {
    const t = await cargar();
    await t.guardarTokenSesion('tok-1');
    expect(keystore.get('acalud_token')).toBe('tok-1');
    expect(local.size).toBe(0);
    expect(await t.tokenActual()).toBe('tok-1');
  });

  it('al arrancar lee el Keystore y borra el token en texto plano de versiones anteriores', async () => {
    keystore.set('acalud_token', 'tok-guardado');
    local.set('acalud_token', 'tok-viejo-en-claro');
    const t = await cargar();
    expect(await t.tokenActual()).toBe('tok-guardado');
    expect(local.has('acalud_token')).toBe(false);
  });

  it('si la clave del Keystore ya no sirve, se descarta y se pide ingresar', async () => {
    keystore.set('acalud_token', 'tok-ilegible');
    falla.get = true;
    const t = await cargar();
    expect(await t.tokenActual()).toBeNull();
    expect(keystore.has('acalud_token')).toBe(false);
  });

  it('sin Keystore utilizable, la sesión queda solo en memoria (nunca en texto plano)', async () => {
    falla.set = true;
    const t = await cargar();
    await t.guardarTokenSesion('tok-2');
    expect(await t.tokenActual()).toBe('tok-2');
    expect(local.size).toBe(0);
  });

  it('cerrar sesión purga el Keystore y la memoria', async () => {
    const t = await cargar();
    await t.guardarTokenSesion('tok-3');
    await t.guardarTokenSesion(null);
    expect(keystore.size).toBe(0);
    expect(await t.tokenActual()).toBeNull();
  });
});

describe('CU-03 A6 · un 401 purga la sesión local', () => {
  it('con el mismo token, se purga; con otra sesión abierta después, no', async () => {
    const t = await cargar();
    await t.guardarTokenSesion('vieja');
    await t.trasRespuesta(401, 'vieja');
    expect(await t.tokenActual()).toBeNull();
    expect(keystore.size).toBe(0);

    await t.guardarTokenSesion('nueva');
    await t.trasRespuesta(401, 'vieja'); // respuesta tardía de un pedido con la sesión anterior
    expect(await t.tokenActual()).toBe('nueva');
  });

  it('otros errores o un 401 sin token no tocan nada', async () => {
    const t = await cargar();
    await t.guardarTokenSesion('tok-4');
    await t.trasRespuesta(403, 'tok-4');
    await t.trasRespuesta(401, null);
    expect(await t.tokenActual()).toBe('tok-4');
  });

  it('conBearer agrega el header solo si hay token', async () => {
    const t = await cargar();
    const sin: Record<string, string> = {};
    expect(await t.conBearer(sin)).toBeNull();
    expect(sin).toEqual({});
    await t.guardarTokenSesion('tok-5');
    const con: Record<string, string> = {};
    await t.conBearer(con);
    expect(con).toEqual({ Authorization: 'Bearer tok-5' });
  });
});

describe('web', () => {
  it('nunca guarda ni envía el token (la sesión es la cookie HttpOnly, V72)', async () => {
    nativo.valor = false;
    const t = await cargar();
    await t.guardarTokenSesion('tok-web');
    expect(await t.tokenActual()).toBeNull();
    // V109: en localStorage solo queda la pista "hubo un ingreso", nunca el token.
    expect([...local.keys()]).toEqual(['acalud_hay_sesion']);
    expect([...local.values()]).not.toContain('tok-web');
    expect(keystore.size).toBe(0);
  });
});

describe('V109 · pista de sesión en la web (evita los 401 de visitantes anónimos)', () => {
  beforeEach(() => {
    nativo.valor = false;
  });

  it('un visitante nuevo no tiene pista: las pantallas públicas no le preguntan a la API', async () => {
    const t = await cargar();
    expect(t.haySesionProbable()).toBe(false);
  });

  it('ingresar marca la pista y salir la borra', async () => {
    const t = await cargar();
    await t.guardarTokenSesion('tok');
    expect(t.haySesionProbable()).toBe(true);
    await t.guardarTokenSesion(null);
    expect(t.haySesionProbable()).toBe(false);
  });

  it('quien ya tenía sesión la recupera cuando la API la confirma (/me)', async () => {
    const t = await cargar();
    t.marcarSesion();
    expect(t.haySesionProbable()).toBe(true);
  });

  it('un 401 de una lectura borra la pista; el 401 de un POST (contraseña mal escrita) no', async () => {
    const t = await cargar();
    t.marcarSesion();
    await t.trasRespuesta(401, null, 'POST');
    expect(t.haySesionProbable()).toBe(true);
    await t.trasRespuesta(401, null, 'GET');
    expect(t.haySesionProbable()).toBe(false);
  });

  it('otros estados no tocan la pista', async () => {
    const t = await cargar();
    t.marcarSesion();
    await t.trasRespuesta(403, null, 'GET');
    await t.trasRespuesta(500, null, 'GET');
    expect(t.haySesionProbable()).toBe(true);
  });

  it('en la APK siempre se pregunta y no se escribe la pista', async () => {
    nativo.valor = true;
    const t = await cargar();
    expect(t.haySesionProbable()).toBe(true);
    t.marcarSesion();
    expect(local.has('acalud_hay_sesion')).toBe(false);
  });
});
