import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EjemplarPorCodigo } from './api';

const nativo = { valor: true, plugin: true };
const escaneo = { resultado: { ScanResult: 'acl-0042', format: 0 } as unknown, error: null as unknown };

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => nativo.valor, isPluginAvailable: () => nativo.plugin },
}));
vi.mock('@capacitor/barcode-scanner', () => ({
  CapacitorBarcodeScanner: {
    scanBarcode: vi.fn(async () => {
      if (escaneo.error) throw escaneo.error;
      return escaneo.resultado;
    }),
  },
  CapacitorBarcodeScannerTypeHint: { ALL: 17 },
  CapacitorBarcodeScannerAndroidScanningLibrary: { MLKIT: 'mlkit' },
}));

const { clasificarFallo, destinoDeAccion, escanear, hayEscaner, normalizarCodigo } = await import('./escaner');

beforeEach(() => {
  nativo.valor = true;
  nativo.plugin = true;
  escaneo.resultado = { ScanResult: 'acl-0042', format: 0 };
  escaneo.error = null;
});

describe('RFM-04 · código de la caja', () => {
  it('acepta el formato de la API y lo pasa a mayúsculas', () => {
    expect(normalizarCodigo('  acl-0042 ')).toBe('ACL-0042');
    expect(normalizarCodigo('ABC')).toBe('ABC');
  });

  it('rechaza lo que no es un código de caja (URL de otro QR, vacío, demasiado corto o largo)', () => {
    for (const t of ['', 'ab', '-ACL', 'https://ejemplo.com/x', 'ACL 0042', 'A'.repeat(61)]) expect(normalizarCodigo(t)).toBeNull();
  });
});

describe('RNFM-04 · errores del escáner por código', () => {
  it('distingue cancelar, permiso negado y fallas de lectura', () => {
    expect(clasificarFallo({ code: 'OS-PLUG-BARC-0006', message: 'x' })).toBe('cancelado');
    expect(clasificarFallo({ code: 'OS-PLUG-BARC-0007' })).toBe('sin-permiso');
    for (const code of ['OS-PLUG-BARC-0004', 'OS-PLUG-BARC-0008', 'OS-PLUG-BARC-0009', 'OS-PLUG-BARC-0010']) expect(clasificarFallo({ code })).toBe('fallo');
  });

  it('no se fía del texto: un mensaje que dice "cancelled" sin código es una falla', () => {
    expect(clasificarFallo(new Error('scan cancelled'))).toBe('fallo');
    expect(clasificarFallo(undefined)).toBe('fallo');
  });
});

describe('escanear()', () => {
  it('devuelve el código leído, normalizado', async () => {
    await expect(escanear()).resolves.toEqual({ tipo: 'codigo', codigo: 'ACL-0042' });
  });

  it('avisa si la etiqueta leída no es de una caja', async () => {
    escaneo.resultado = { ScanResult: 'https://otra-cosa.test', format: 0 };
    await expect(escanear()).resolves.toEqual({ tipo: 'ajeno' });
  });

  it('traduce el rechazo del plugin', async () => {
    escaneo.error = { code: 'OS-PLUG-BARC-0007' };
    await expect(escanear()).resolves.toEqual({ tipo: 'fallo', fallo: 'sin-permiso' });
  });

  it('solo hay escáner en la APK nativa con el plugin registrado', () => {
    expect(hayEscaner()).toBe(true);
    nativo.plugin = false;
    expect(hayEscaner()).toBe(false);
    nativo.plugin = true;
    nativo.valor = false;
    expect(hayEscaner()).toBe(false);
  });
});

describe('CU-22 A7 · acciones de la caja', () => {
  const base: EjemplarPorCodigo = {
    rol: 'encargado',
    producto: { id: 'p1', titulo: 'Dobble' },
    ejemplar: { id: 'e1', codigo: 'ACL-0042', ubicacion: 'on_loan', condicion: 'intact', prestamo: { id: 'l1', docente: 'Ana', curso: '4.º B', desde: '2026-12-01T00:00:00Z' }, tickets_abiertos: [] },
    mi_prestamo_id: null,
    acciones: [],
  };

  it('arma cada destino con la escuela y lo que la pantalla necesita precargar', () => {
    expect(destinoDeAccion('ver_ficha', 'i1', base).href).toBe('/institucion/ludoteca?institucion=i1&producto=p1');
    expect(destinoDeAccion('prestar', 'i1', base).href).toBe('/institucion/ludoteca/prestamos?institucion=i1&ejemplar=e1');
    expect(destinoDeAccion('devolver', 'i1', base).href).toBe('/institucion/ludoteca/prestamos?institucion=i1&prestamo=l1');
    expect(destinoDeAccion('reportar', 'i1', base).href).toBe('/institucion/ludoteca/servicios/nueva?institucion=i1&ejemplar=e1');
  });

  it('el docente carga la sesión de su propio préstamo', () => {
    const docente: EjemplarPorCodigo = { ...base, rol: 'docente', ejemplar: null, mi_prestamo_id: 'l9' };
    expect(destinoDeAccion('cargar_sesion', 'i1', docente).href).toBe('/institucion/ludoteca/sesiones/nueva?institucion=i1&prestamo=l9');
    expect(destinoDeAccion('ver_ficha', 'i1', docente).texto).toBe('Ver la ficha del juego');
  });
});
