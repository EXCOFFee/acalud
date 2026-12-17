'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, EstadoCarga, Tabs } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError } from '@/lib/api';
import { PestanaRecuperos } from './recuperos';
import { PestanaSuscripciones } from './suscripciones';
import { PestanaTickets } from './tickets';

/** CU-34 (v2) · Gestión de Suscripciones, Tickets y Recupero B2B (Backoffice, Módulo C). */
export default function AdminSuscripcionesPage() {
  const router = useRouter();
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    api
      .me()
      .then((p) => setEsAdmin(p.es_admin))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/suscripciones'); // A1
        else setEsAdmin(false);
      });
  }, [router]);

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Backoffice · Ludoteca B2B</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Suscripciones, Tickets y Recupero</h1>
        {esAdmin === null ? <EstadoCarga>Verificando permisos…</EstadoCarga> : null}
        {esAdmin === false ? <Alerta tipo="aviso">No tenés permisos de administrador para acceder a esta sección.</Alerta> : null}
        {esAdmin ? (
          <Tabs
            etiqueta="Vistas de la gestión B2B"
            pestanas={[
              { id: 'suscripciones', etiqueta: 'Suscripciones y Pagos', contenido: <PestanaSuscripciones /> },
              { id: 'tickets', etiqueta: 'Tickets de Mantenimiento, Reposición y Jornadas', contenido: <PestanaTickets /> },
              { id: 'recuperos', etiqueta: 'Recuperos y Cierres', contenido: <PestanaRecuperos /> },
            ]}
          />
        ) : null}
      </main>
    </>
  );
}
