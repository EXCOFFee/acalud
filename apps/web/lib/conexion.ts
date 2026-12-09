'use client';

import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';

/**
 * RNFM-03 (V103) · Préstamos y devoluciones solo con conexión: la cola offline es de la Fase 2
 * (ADR-007), así que sin red no se intenta registrar nada. En la APK se usa @capacitor/network
 * (en el WebView de Android `navigator.onLine` no es confiable); en el navegador, `navigator.onLine`
 * y sus eventos. Saber que "hay red" no garantiza llegar al servidor: si el pedido igual falla, cada
 * pantalla muestra su error de conexión de siempre.
 */

/** Texto literal de RNFM-03 / CU-23 / CU-24. */
export const SIN_CONEXION_PRESTAMOS = 'Se requiere conexión a internet para registrar préstamos físicos.';

const nativo = (): boolean => {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Network');
  } catch {
    return false;
  }
};

export async function hayConexion(): Promise<boolean> {
  if (nativo()) {
    try {
      const { Network } = await import('@capacitor/network');
      return (await Network.getStatus()).connected;
    } catch {
      return true; // si el plugin falla, decide el pedido real (y su error de conexión)
    }
  }
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

/** Avisa cada cambio de conectividad; devuelve la función para dejar de escuchar. */
export function escucharConexion(alCambiar: (enLinea: boolean) => void): () => void {
  if (nativo()) {
    let quitar: (() => void) | null = null;
    let activo = true;
    void import('@capacitor/network').then(async ({ Network }) => {
      const h = await Network.addListener('networkStatusChange', (s) => alCambiar(s.connected));
      if (activo) quitar = () => void h.remove();
      else void h.remove();
    });
    return () => {
      activo = false;
      quitar?.();
    };
  }
  const enLinea = (): void => alCambiar(true);
  const sinRed = (): void => alCambiar(false);
  window.addEventListener('online', enLinea);
  window.addEventListener('offline', sinRed);
  return () => {
    window.removeEventListener('online', enLinea);
    window.removeEventListener('offline', sinRed);
  };
}

/** Estado de la conexión para mostrar el aviso antes de que la persona complete el formulario. */
export function useConexion(): boolean {
  const [enLinea, setEnLinea] = useState(true);
  useEffect(() => {
    let vivo = true;
    void hayConexion().then((c) => vivo && setEnLinea(c));
    const dejar = escucharConexion(setEnLinea);
    return () => {
      vivo = false;
      dejar();
    };
  }, []);
  return enLinea;
}
