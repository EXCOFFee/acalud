'use client';

import { useState } from 'react';
import { Boton, Dialogo, IconoFavorito, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

type TipoFavoritable = 'producto' | 'editorial';

const CAMPO: Record<TipoFavoritable, 'producto_id' | 'editorial_id'> = {
  producto: 'producto_id',
  editorial: 'editorial_id',
};

// Textos literales del CU-09.
export const FAVORITO_GUARDADO = 'Guardado en tus favoritos.';
export const FAVORITO_ELIMINADO = 'Eliminado de tus favoritos.';
export const FAVORITO_ERROR = 'No pudimos actualizar tus favoritos en este momento. Intentá nuevamente.';
const AVISO_ANONIMO = 'Iniciá sesión o creá tu cuenta para guardar tus juegos y editoriales favoritas';

interface BotonFavoritoProps {
  tipo: TipoFavoritable;
  itemId: string;
  /** `null` = no guardado. El padre resuelve este valor a partir de `api.misFavoritos()`. */
  favoritoId: string | null;
  onCambio: (favoritoId: string | null) => void;
}

/**
 * CU-09 · Toggle de favorito en un solo toque. Sin sesión (A1) no navega: abre un aviso con accesos a
 * iniciar sesión y registrarse que conservan la página actual para volver. Si el servidor falla (A6)
 * el ícono no cambia, porque solo se actualiza después de que el servidor confirma.
 */
export function BotonFavorito({ tipo, itemId, favoritoId, onCambio }: BotonFavoritoProps) {
  const { notificar } = useToast();
  const [ocupado, setOcupado] = useState(false);
  const [avisoSesion, setAvisoSesion] = useState(false);

  async function alHacerClic(): Promise<void> {
    setOcupado(true);
    try {
      if (favoritoId === null) {
        const r = await api.guardarFavorito(CAMPO[tipo], itemId);
        onCambio(r.id);
        notificar(FAVORITO_GUARDADO, 'ok');
      } else {
        await api.quitarFavorito(favoritoId);
        onCambio(null);
        notificar(FAVORITO_ELIMINADO, 'ok');
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAvisoSesion(true); // A1
      } else if (err instanceof ApiError && err.status === 404 && favoritoId === null) {
        notificar(err.message, 'error'); // A4: ya no está disponible en el catálogo
      } else {
        notificar(FAVORITO_ERROR, 'error'); // A6
      }
    } finally {
      setOcupado(false);
    }
  }

  const volver = typeof window === 'undefined' ? '/catalogo' : encodeURIComponent(window.location.pathname + window.location.search);

  return (
    <>
      <button
        type="button"
        className="favorito-boton"
        onClick={alHacerClic}
        disabled={ocupado}
        aria-pressed={favoritoId !== null}
        aria-label={favoritoId !== null ? 'Quitar de favoritos' : 'Guardar en favoritos'}
        title={favoritoId !== null ? 'Quitar de favoritos' : 'Guardar en favoritos'}
      >
        <IconoFavorito relleno={favoritoId !== null} size={19} />
      </button>
      {avisoSesion ? (
        <Dialogo
          abierto
          onCerrar={() => setAvisoSesion(false)}
          titulo="Guardá tus favoritos"
          acciones={
            <>
              <Boton variante="fantasma" href={`/registro?volver=${volver}`}>
                Crear cuenta
              </Boton>
              <Boton href={`/login?volver=${volver}`}>Iniciar sesión</Boton>
            </>
          }
        >
          <p>{AVISO_ANONIMO}</p>
        </Dialogo>
      ) : null}
    </>
  );
}
