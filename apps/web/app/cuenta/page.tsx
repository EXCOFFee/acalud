'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Alerta,
  IconoAjustes,
  IconoDado,
  IconoEscuela,
  IconoFavorito,
  IconoNotas,
  IconoPaquete,
} from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type PerfilPropio } from '@/lib/api';
import { PerfilPedagogicoForm } from './perfil-pedagogico';

export default function CuentaPage() {
  const router = useRouter();
  const [perfil, setPerfil] = useState<PerfilPropio | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'listo' | 'error'>('cargando');
  // CU-05: el nombre del saludo se actualiza al guardar el perfil.
  const [nombreSaludo, setNombreSaludo] = useState('');

  useEffect(() => {
    let vivo = true;
    api
      .me()
      .then((p) => {
        if (!vivo) return;
        setPerfil(p);
        setNombreSaludo(p.nombre);
        setEstado('listo');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace(`/login?volver=${encodeURIComponent('/cuenta')}`);
        else if (vivo) setEstado('error');
      });
    return () => {
      vivo = false;
    };
  }, [router]);

  return (
    <>
      <SiteNav />

      <div className="contenedor">
        {estado === 'cargando' ? (
          <p style={{ color: 'var(--tinta-suave)' }}>Cargando tu cuenta…</p>
        ) : null}

        {estado === 'error' ? (
          <Alerta tipo="error">
            No pudimos cargar tu cuenta. <Link href="/login">Volvé a ingresar</Link>.
          </Alerta>
        ) : null}

        {estado === 'listo' && perfil ? (
          <>
            <p className="eyebrow">Tu cuenta</p>
            <h1 style={{ fontSize: '2.2rem', margin: '0.2rem 0 1.4rem' }}>Hola, {nombreSaludo}</h1>
            {perfil.capacidades_limitadas ? (
              <Alerta tipo="aviso">
                Verificá tu email para habilitar compras y recursos licenciados.
              </Alerta>
            ) : null}
            <p style={{ margin: '0 0 1.2rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <Link className="boton boton--fantasma" href="/cuenta/pedidos">
                <IconoPaquete size={18} /> Ver mis pedidos
              </Link>
              <Link className="boton boton--fantasma" href="/cuenta/favoritos">
                <IconoFavorito size={18} /> Mis favoritos
              </Link>
              <Link className="boton boton--fantasma" href="/institucion">
                <IconoEscuela size={18} /> Mi institución
              </Link>
              <Link className="boton boton--fantasma" href="/mis-juegos">
                <IconoDado size={18} /> Mis juegos asignados
              </Link>
              <Link className="boton boton--fantasma" href="/mis-sesiones">
                <IconoNotas size={18} /> Mis sesiones
              </Link>
              {perfil.es_admin ? (
                <Link className="boton boton--fantasma" href="/admin">
                  <IconoAjustes size={18} /> Panel de administración
                </Link>
              ) : null}
            </p>
            <PerfilPedagogicoForm onNombre={(n) => setNombreSaludo(n.split(' ')[0] ?? n)} />
          </>
        ) : null}
      </div>
    </>
  );
}
