'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { SiteNav } from '@/components/site-nav';

/**
 * CU-28 (v2) unifica los reportes de uso (CU-031 v1) y el dashboard pedagógico (CU-033 v1) en
 * /institucion/dashboard (decisión del usuario, 2026-12-04). Con export estático no hay redirect
 * del servidor: se reemplaza la entrada del historial para que "Atrás" no vuelva acá.
 */
export default function ReportesRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/institucion/dashboard${window.location.search}`);
  }, [router]);
  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '1.6rem' }}>
        <p>
          Los reportes ahora están en el <Link href="/institucion/dashboard">Dashboard y Reportes del PI</Link>.
        </p>
      </main>
    </>
  );
}
