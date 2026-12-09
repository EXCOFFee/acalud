import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const estado = { nativo: false, conectado: true, falla: false };
const oyentes: ((s: { connected: boolean }) => void)[] = [];

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => estado.nativo, isPluginAvailable: () => estado.nativo },
}));
vi.mock('@capacitor/network', () => ({
  Network: {
    getStatus: vi.fn(async () => {
      if (estado.falla) throw new Error('sin plugin');
      return { connected: estado.conectado, connectionType: estado.conectado ? 'wifi' : 'none' };
    }),
    addListener: vi.fn(async (_evento: string, cb: (s: { connected: boolean }) => void) => {
      oyentes.push(cb);
      return { remove: async () => void oyentes.splice(oyentes.indexOf(cb), 1) };
    }),
  },
}));

/** Ventana mínima con los eventos online/offline (vitest corre en Node). */
class VentanaFalsa extends EventTarget {}
let navegadorEnLinea = true;

beforeEach(() => {
  Object.assign(estado, { nativo: false, conectado: true, falla: false });
  oyentes.length = 0;
  navegadorEnLinea = true;
  vi.stubGlobal('window', new VentanaFalsa());
  vi.stubGlobal('navigator', {
    get onLine() {
      return navegadorEnLinea;
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const { escucharConexion, hayConexion, SIN_CONEXION_PRESTAMOS } = await import('./conexion');

describe('RNFM-03 · conexión para préstamos físicos', () => {
  it('el texto es el literal del requisito', () => {
    expect(SIN_CONEXION_PRESTAMOS).toBe('Se requiere conexión a internet para registrar préstamos físicos.');
  });

  it('en el navegador usa navigator.onLine y sus eventos', async () => {
    expect(await hayConexion()).toBe(true);
    navegadorEnLinea = false;
    expect(await hayConexion()).toBe(false);

    const vistos: boolean[] = [];
    const dejar = escucharConexion((c) => vistos.push(c));
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    dejar();
    window.dispatchEvent(new Event('offline')); // ya no escucha
    expect(vistos).toEqual([false, true]);
  });

  it('en la APK pregunta al plugin Network, no a navigator.onLine', async () => {
    estado.nativo = true;
    navegadorEnLinea = true; // el WebView puede decir que hay red aunque no la haya
    estado.conectado = false;
    expect(await hayConexion()).toBe(false);
    estado.conectado = true;
    expect(await hayConexion()).toBe(true);
  });

  it('en la APK escucha networkStatusChange y deja de escuchar', async () => {
    estado.nativo = true;
    const vistos: boolean[] = [];
    const dejar = escucharConexion((c) => vistos.push(c));
    await vi.waitFor(() => expect(oyentes).toHaveLength(1));
    oyentes[0]!({ connected: false });
    dejar();
    await vi.waitFor(() => expect(oyentes).toHaveLength(0));
    expect(vistos).toEqual([false]);
  });

  it('si el plugin falla no bloquea: decide el pedido real', async () => {
    estado.nativo = true;
    estado.falla = true;
    expect(await hayConexion()).toBe(true);
  });
});
