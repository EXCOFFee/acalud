'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alerta, EstadoCarga, IconoCarpeta, IconoCarrito, IconoDado, IconoDocumento, IconoEscuela, IconoFavorito, IconoGraficoBarras, IconoLibro, IconoPaquete } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError } from '@/lib/api';

/**
 * Hub del panel de administración. `es_admin` es un rol global de plataforma (distinto del
 * "encargado" institucional) — se completa con más enlaces a medida que se implementan las
 * unidades de F1-F6.
 */
export default function AdminPage() {
  const router = useRouter();
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');

  useEffect(() => {
    api
      .me()
      .then((p) => {
        setEsAdmin(p.es_admin);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin');
        else setEstado('error');
      });
  }, [router]);

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Administración</p>
        <h1 style={{ fontSize: 'clamp(1.8rem, 5vw, 2.6rem)', margin: '0.3rem 0 1.2rem' }}>Panel de admin</h1>

        {estado === 'cargando' ? <EstadoCarga>Cargando…</EstadoCarga> : null}
        {estado === 'error' ? <Alerta tipo="error">No pudimos cargar tu perfil.</Alerta> : null}

        {estado === 'ok' && esAdmin === false ? (
          <Alerta tipo="aviso">No tenés permisos de administrador para acceder a esta sección.</Alerta>
        ) : null}

        {estado === 'ok' && esAdmin ? (
          <div className="tarjeta" style={{ padding: '1.2rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {/* CU-30 (v2) · Gestión de catálogo. Categorías, recursos, encuestas y propuestas pasan a Fase 2:
                se ocultan del panel (decisión del 2026-12-02); su código se retira al final de v2. */}
            <Link className="boton boton--fantasma" href="/admin/productos">
              <IconoDado size={18} /> Juegos físicos
            </Link>
            <Link className="boton boton--fantasma" href="/admin/editoriales">
              <IconoLibro size={18} /> Editoriales
            </Link>
            <Link className="boton boton--fantasma" href="/admin/taxonomia">
              <IconoCarpeta size={18} /> Taxonomía pedagógica
            </Link>
            <Link className="boton boton--fantasma" href="/admin/paquetes">
              <IconoPaquete size={18} /> Paquetes base de ludoteca
            </Link>
            {/* CU-33 (v2) · Módulo C. */}
            <Link className="boton boton--fantasma" href="/admin/cotizaciones">
              <IconoDocumento size={18} /> Cotizaciones y Presupuestos B2B
            </Link>
            {/* CU-31 (v2) · Abastecimiento. */}
            <Link className="boton boton--fantasma" href="/admin/inventario">
              <IconoPaquete size={18} /> Inventario y Compras a Editoriales
            </Link>
            {/* CU-32 (v2) · ciclo operativo B2C. */}
            <Link className="boton boton--fantasma" href="/admin/ordenes">
              <IconoCarrito size={18} /> Órdenes B2C y Despachos
            </Link>
            {/* CU-34 (v2) · ciclo operativo B2B. */}
            <Link className="boton boton--fantasma" href="/admin/suscripciones">
              <IconoEscuela size={18} /> Suscripciones, Tickets y Recupero
            </Link>
            {/* CU-35 (v2) · moderación de reseñas. */}
            <Link className="boton boton--fantasma" href="/admin/resenas">
              <IconoFavorito size={18} /> Moderación de Reseñas Pedagógicas
            </Link>
            {/* CU-36 (v2) · tablero comercial interno. */}
            <Link className="boton boton--fantasma" href="/admin/metricas">
              <IconoGraficoBarras size={18} /> Métricas Comerciales Internas
            </Link>
          </div>
        ) : null}
      </main>
    </>
  );
}
