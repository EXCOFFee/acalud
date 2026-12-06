/**
 * CU-05 (v2) · Actualizar Perfil Pedagógico. Reglas del formulario (paso 6 y A4) que repite el
 * servidor. Se validan en el dominio, no en Zod, para devolver un mensaje por campo.
 */
import { normalizarNombreCompleto } from './nombre';
import { NOMBRE_MAX, NOMBRE_MIN } from './registro';

export const MAX_OPCIONES = 50;
export const MENSAJE_PERFIL_ACTUALIZADO = '¡Perfil pedagógico actualizado! Ya podés filtrar el catálogo adaptado a tus niveles y materias.';

export type CampoPerfil = 'nombre_completo' | 'niveles' | 'materias';
export interface ErrorCampoPerfil {
  campo: CampoPerfil;
  mensaje: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DatosPerfilPedagogico {
  nombreCompleto: string;
  niveles: string[];
  materias: string[];
  notifyOffers: boolean;
}

export function validarPerfilPedagogico(d: {
  nombre_completo?: unknown;
  niveles?: unknown;
  materias?: unknown;
  notify_offers?: unknown;
}): { ok: true; datos: DatosPerfilPedagogico } | { ok: false; errores: ErrorCampoPerfil[] } {
  const errores: ErrorCampoPerfil[] = [];

  const nombre = typeof d.nombre_completo === 'string' ? normalizarNombreCompleto(d.nombre_completo) : '';
  const largo = [...nombre].length;
  if (largo < NOMBRE_MIN || largo > NOMBRE_MAX) {
    errores.push({ campo: 'nombre_completo', mensaje: `Ingresá tu nombre y apellido (entre ${NOMBRE_MIN} y ${NOMBRE_MAX} caracteres).` });
  }

  const ids = (valor: unknown, campo: 'niveles' | 'materias', etiqueta: string): string[] => {
    const lista = valor === undefined || valor === null ? [] : valor;
    if (!Array.isArray(lista) || lista.length > MAX_OPCIONES || !lista.every((x) => typeof x === 'string' && UUID.test(x))) {
      errores.push({ campo, mensaje: `Alguna de las ${etiqueta} elegidas no es válida. Recargá la pantalla e intentá de nuevo.` });
      return [];
    }
    return [...new Set((lista as string[]).map((x) => x.toLowerCase()))];
  };
  const niveles = ids(d.niveles, 'niveles', 'etapas educativas');
  const materias = ids(d.materias, 'materias', 'materias');

  if (errores.length > 0) return { ok: false, errores };
  return { ok: true, datos: { nombreCompleto: nombre, niveles, materias, notifyOffers: d.notify_offers === true } };
}
