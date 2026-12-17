'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, EstadoCarga, Tabs } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type EditorialAdmin } from '@/lib/api';
import { PestanaCompras } from './compras';
import { PestanaFlota, PestanaStock } from './stock-flota';

/** CU-31 (v2) · Inventario y Compras a Editoriales (Backoffice, Módulo C). */
export default function AdminInventarioPage() {
  const router = useRouter();
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);
  const [editoriales, setEditoriales] = useState<EditorialAdmin[]>([]);
  // Sube cuando una recepción o un movimiento cambia el stock, para refrescar las otras solapas.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    api
      .me()
      .then((p) => {
        setEsAdmin(p.es_admin);
        if (p.es_admin) void api.listarEditorialesAdmin().then((r) => setEditoriales(r.editoriales));
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/inventario'); // A1 / A6
        else setEsAdmin(false);
      });
  }, [router]);

  const cambio = (): void => setVersion((v) => v + 1);

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Backoffice · Abastecimiento</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Inventario y Compras a Editoriales</h1>

        {esAdmin === null ? <EstadoCarga>Verificando permisos…</EstadoCarga> : null}
        {esAdmin === false ? <Alerta tipo="aviso">No tenés permisos de administrador para acceder a esta sección.</Alerta> : null}

        {esAdmin ? (
          <Tabs
            etiqueta="Vistas del inventario"
            pestanas={[
              { id: 'compras', etiqueta: 'Compras a Editoriales / Lotes', contenido: <PestanaCompras editoriales={editoriales} onCambioStock={cambio} /> },
              { id: 'stock', etiqueta: 'Resumen de Stock Segregado', contenido: <PestanaStock version={version} /> },
              { id: 'flota', etiqueta: 'Flota Serializada', contenido: <PestanaFlota version={version} onCambioStock={cambio} /> },
            ]}
          />
        ) : null}
      </main>
    </>
  );
}
