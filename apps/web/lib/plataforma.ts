/**
 * ADR-006 (V99) · Perfil de build. `NEXT_PUBLIC_BUILD_TARGET=mobile` arma el paquete de la APK
 * (`pnpm build:mobile`). Next reemplaza la variable al compilar, así que las ramas que dependen de
 * `ES_MOVIL` se resuelven en el build y el código que no corresponde no entra en ese paquete.
 */
export const ES_MOVIL = process.env.NEXT_PUBLIC_BUILD_TARGET === 'mobile';

/** Pantalla de inicio de la APK (Módulo B). */
export const INICIO_MOVIL = '/app';

export { rutaPermitidaEnMovil } from './rutas-movil.mjs';
