'use client';

import { useEffect, useId } from 'react';
import { ES_MOVIL } from '@/lib/plataforma';

/**
 * CU-03 (v2) · Cierre de sesión en el navegador: a dónde se vuelve, qué aviso se muestra, cómo se
 * propaga a las otras pestañas (A4) y cómo se detectan cambios sin guardar (A1).
 */

// ── Rutas ──────────────────────────────────────────────────────────────────────────────────────

/** Pantallas que exigen sesión; si la sesión ya no existe no deben quedar visibles (A3). */
const PREFIJOS_PRIVADOS = ['/app', '/institucion', '/admin', '/cuenta', '/mis-sesiones', '/elegir-contexto'];
/** Módulos B (ludoteca institucional) y C (Backoffice): al salir se vuelve al acceso (RN-03.4). */
const PREFIJOS_INSTITUCIONALES = ['/app', '/institucion', '/admin', '/mis-sesiones', '/elegir-contexto'];

function empiezaCon(ruta: string, prefijos: string[]): boolean {
  return prefijos.some((p) => ruta === p || ruta.startsWith(`${p}/`));
}

export const esRutaPrivada = (ruta: string): boolean => empiezaCon(ruta, PREFIJOS_PRIVADOS);

/** Paso 7 y RN-03.4: desde la tienda se vuelve al inicio público del catálogo; desde B o C, al acceso. */
export const destinoTrasSalir = (ruta: string): string =>
  // En la APK no hay tienda adonde volver (V99): siempre al acceso.
  ES_MOVIL || empiezaCon(ruta, PREFIJOS_INSTITUCIONALES) ? '/login' : '/catalogo';

// ── Aviso de salida ────────────────────────────────────────────────────────────────────────────

export interface AvisoSalida {
  texto: string;
  tipo: 'ok' | 'aviso';
}

const CLAVE_AVISO = 'acalud_aviso_salida';

export const AVISO_CERRADA: AvisoSalida = { texto: 'Cerraste tu sesión de forma segura.', tipo: 'ok' };
export const AVISO_YA_CERRADA: AvisoSalida = { texto: 'Tu sesión fue cerrada.', tipo: 'ok' };
export const AVISO_SIN_CONFIRMAR: AvisoSalida = {
  texto:
    'No pudimos confirmar el cierre con el servidor por un problema de conexión. Cerrá la pestaña del navegador si estás en una computadora compartida.',
  tipo: 'aviso',
};

/** Deja el aviso para la pantalla de destino. Va en sessionStorage: no sobrevive a la pestaña. */
export function guardarAvisoSalida(aviso: AvisoSalida): void {
  try {
    sessionStorage.setItem(CLAVE_AVISO, JSON.stringify(aviso));
  } catch {
    /* sin sessionStorage: se pierde el aviso, el cierre igual se hizo */
  }
}

/** Lee el aviso pendiente y lo borra: se muestra una sola vez. */
export function tomarAvisoSalida(): AvisoSalida | null {
  try {
    const crudo = sessionStorage.getItem(CLAVE_AVISO);
    if (crudo === null) return null;
    sessionStorage.removeItem(CLAVE_AVISO);
    const a: unknown = JSON.parse(crudo);
    if (typeof a === 'object' && a !== null && 'texto' in a && typeof a.texto === 'string') {
      return { texto: a.texto, tipo: 'tipo' in a && a.tipo === 'aviso' ? 'aviso' : 'ok' };
    }
  } catch {
    /* contenido dañado o sin sessionStorage */
  }
  return null;
}

/** Paso 6: nada de la sesión queda en la memoria de esta pestaña (formularios, vistas previas, ajustes). */
export function limpiarMemoriaDePestana(): void {
  try {
    sessionStorage.clear();
  } catch {
    /* sin sessionStorage */
  }
}

// ── Varias pestañas (A4) ───────────────────────────────────────────────────────────────────────

const CANAL = 'acalud-sesion';

/** Avisa a las demás pestañas de Acalud que la sesión se cerró. */
export function avisarSalidaAOtrasPestanas(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const canal = new BroadcastChannel(CANAL);
  canal.postMessage('cerrada');
  canal.close();
}

/** Escucha el cierre hecho en otra pestaña. Devuelve la función que deja de escuchar. */
export function alCerrarseEnOtraPestana(alCerrar: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const canal = new BroadcastChannel(CANAL);
  canal.onmessage = (e: MessageEvent<unknown>) => {
    if (e.data === 'cerrada') alCerrar();
  };
  return () => canal.close();
}

// ── Cambios sin guardar (A1) ───────────────────────────────────────────────────────────────────

const conCambios = new Set<string>();

/** ¿Hay algún formulario abierto con cambios sin guardar? Decide si el cierre pide confirmación. */
export const hayCambiosSinGuardar = (): boolean => conCambios.size > 0;

/**
 * Un formulario declara si tiene cambios sin guardar. Mientras sean ciertos, el cierre de sesión
 * pide confirmación y el navegador avisa antes de cerrar la pestaña.
 */
export function useCambiosSinGuardar(sucio: boolean): void {
  const id = useId();
  useEffect(() => {
    if (!sucio) return;
    conCambios.add(id);
    const avisar = (e: BeforeUnloadEvent): void => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => {
      conCambios.delete(id);
      window.removeEventListener('beforeunload', avisar);
    };
  }, [sucio, id]);
}
