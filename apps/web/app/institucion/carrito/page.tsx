'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Fase 2 (decisión V45, CU-10): la compra institucional en lote quedó oculta. La pantalla anterior
// está en el historial de git y se borra con el retiro de Fase 2 (etiqueta v1-final).
export default function OcultaPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/institucion');
  }, [router]);
  return null;
}
