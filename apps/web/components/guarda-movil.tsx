'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { INICIO_MOVIL, rutaPermitidaEnMovil } from '@/lib/plataforma';

/**
 * ADR-006 (V99) · Guarda de rutas de la APK: cualquier pantalla fuera del Módulo B (un enlace viejo,
 * un "Atrás" o una ruta escrita a mano) lleva al inicio móvil. Es la segunda barrera: la primera es
 * que esas pantallas ni siquiera están en el paquete (poda del export). Solo se monta en el build móvil.
 */
export function GuardaMovil() {
  const ruta = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (!rutaPermitidaEnMovil(ruta)) router.replace(INICIO_MOVIL);
  }, [ruta, router]);
  return null;
}

/** Redirección inmediata del lado del cliente (el export estático no tiene servidor que redirija). */
export function IrA({ destino }: { destino: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(destino);
  }, [destino, router]);
  return null;
}
