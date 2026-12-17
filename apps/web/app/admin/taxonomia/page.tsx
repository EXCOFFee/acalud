'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, Insignia, Tabla, useToast, type ColumnaTabla } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type NivelTaxonomia, type TerminoTaxonomia, type TipoTaxonomia } from '@/lib/api';

const TITULO: Record<TipoTaxonomia, { plural: string; singular: string }> = {
  materias: { plural: 'Materias / Áreas', singular: 'materia' },
  habilidades: { plural: 'Habilidades blandas', singular: 'habilidad blanda' },
};

/** CU-30 (v2) A3 · Taxonomía Pedagógica. */
export default function AdminTaxonomiaPage() {
  const router = useRouter();
  const { notificar } = useToast();
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [niveles, setNiveles] = useState<NivelTaxonomia[]>([]);
  const [terminos, setTerminos] = useState<Record<TipoTaxonomia, TerminoTaxonomia[]>>({ materias: [], habilidades: [] });
  const [editando, setEditando] = useState<{ tipo: TipoTaxonomia; termino: TerminoTaxonomia | null } | null>(null);
  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [aBorrar, setABorrar] = useState<{ tipo: TipoTaxonomia; termino: TerminoTaxonomia } | null>(null);

  const cargar = useCallback(() => {
    api
      .verTaxonomiaAdmin()
      .then((t) => {
        setNiveles(t.niveles);
        setTerminos({ materias: t.materias, habilidades: t.habilidades });
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/taxonomia');
        else setEstado('error');
      });
  }, [router]);

  useEffect(() => {
    api
      .me()
      .then((p) => {
        setEsAdmin(p.es_admin);
        if (p.es_admin) cargar();
      })
      .catch(() => setEsAdmin(false));
  }, [cargar]);

  function abrir(tipo: TipoTaxonomia, termino: TerminoTaxonomia | null): void {
    setError(null);
    setNombre(termino?.nombre ?? '');
    setDescripcion(termino?.descripcion ?? '');
    setEditando({ tipo, termino });
  }

  async function guardar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!editando) return;
    if (!nombre.trim()) {
      setError('Completá el nombre.');
      return;
    }
    const datos = { nombre: nombre.trim(), ...(editando.tipo === 'habilidades' ? { descripcion: descripcion.trim() || null } : {}) };
    try {
      if (editando.termino) await api.editarTerminoTaxonomia(editando.tipo, editando.termino.id, datos);
      else await api.crearTerminoTaxonomia(editando.tipo, datos);
      notificar(`Se guardó '${datos.nombre}'.`, 'ok');
      setEditando(null);
      cargar();
    } catch (err) {
      setError(err instanceof ApiError ? (err.problema.detail ?? 'Revisá los datos.') : 'No pudimos conectar.');
    }
  }

  async function borrar(): Promise<void> {
    const b = aBorrar;
    setABorrar(null);
    if (!b) return;
    try {
      await api.eliminarTerminoTaxonomia(b.tipo, b.termino.id);
      notificar(`Se eliminó '${b.termino.nombre}'.`, 'ok');
      cargar();
    } catch (err) {
      // A3: en uso por juegos o perfiles docentes → el servidor informa cuáles.
      notificar(err instanceof ApiError ? (err.problema.detail ?? 'No se pudo eliminar.') : 'No pudimos conectar.', 'error');
    }
  }

  const columnasTermino = (tipo: TipoTaxonomia): ColumnaTabla<TerminoTaxonomia>[] => [
    { clave: 'nombre', encabezado: 'Nombre', ajustar: true, render: (t) => t.nombre },
    ...(tipo === 'habilidades' ? [{ clave: 'desc', encabezado: 'Descripción', ajustar: true, render: (t: TerminoTaxonomia) => t.descripcion ?? '—' }] : []),
    { clave: 'uso', encabezado: 'En uso', render: (t) => `${t.juegos_que_la_usan} juego(s), ${t.perfiles_que_la_usan} perfil(es)` },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (t) => (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <Boton variante="fantasma" onClick={() => abrir(tipo, t)}>
            Renombrar
          </Boton>
          <Boton variante="peligro" onClick={() => setABorrar({ tipo, termino: t })}>
            Eliminar
          </Boton>
        </div>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Gestión de catálogo</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Taxonomía pedagógica</h1>
        {esAdmin === false ? <Alerta tipo="aviso">No tenés permisos de administrador para acceder a esta sección.</Alerta> : null}
        {estado === 'cargando' && esAdmin ? <EstadoCarga>Cargando…</EstadoCarga> : null}
        {estado === 'error' ? <EstadoError titulo="No pudimos cargar la taxonomía" /> : null}

        {esAdmin && estado === 'ok' ? (
          <>
            <h2 style={{ fontSize: '1.2rem' }}>Niveles educativos</h2>
            <p className="campo__ayuda">Fijos. La habilitación para ludotecas B2B está protegida (solo Inicial, Primaria y Secundaria).</p>
            <ul style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', listStyle: 'none', padding: 0, margin: '0.6rem 0 1.6rem' }}>
              {niveles.map((n) => (
                <li key={n.id}>
                  <Insignia variante={n.habilitado_b2b ? 'ok' : 'neutra'}>
                    {n.nombre} · {n.habilitado_b2b ? 'B2C y B2B' : 'Solo B2C'}
                  </Insignia>
                </li>
              ))}
            </ul>

            {(['materias', 'habilidades'] as TipoTaxonomia[]).map((tipo) => (
              <section key={tipo} style={{ marginBottom: '1.8rem' }} aria-labelledby={`titulo-${tipo}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                  <h2 id={`titulo-${tipo}`} style={{ fontSize: '1.2rem' }}>
                    {TITULO[tipo].plural}
                  </h2>
                  <Boton variante="primario" onClick={() => abrir(tipo, null)}>
                    Agregar {TITULO[tipo].singular}
                  </Boton>
                </div>
                {terminos[tipo].length === 0 ? (
                  <Alerta tipo="aviso">Todavía no hay {TITULO[tipo].plural.toLowerCase()}.</Alerta>
                ) : (
                  <Tabla titulo={TITULO[tipo].plural} columnas={columnasTermino(tipo)} filas={terminos[tipo]} claveFila={(t) => t.id} />
                )}
              </section>
            ))}
          </>
        ) : null}

        <Dialogo
          abierto={editando !== null}
          onCerrar={() => setEditando(null)}
          titulo={editando ? `${editando.termino ? 'Renombrar' : 'Agregar'} ${editando ? TITULO[editando.tipo].singular : ''}` : ''}
        >
          <form noValidate onSubmit={(e) => void guardar(e)}>
            {error ? <Alerta tipo="error">{error}</Alerta> : null}
            <Campo id="nombre_termino" etiqueta="Nombre *" required autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} />
            {editando?.tipo === 'habilidades' ? (
              <Campo id="descripcion_termino" etiqueta="Descripción" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
            ) : null}
            <Boton variante="primario" bloque type="submit">
              Guardar
            </Boton>
          </form>
        </Dialogo>

        <Dialogo
          abierto={aBorrar !== null}
          onCerrar={() => setABorrar(null)}
          titulo="Eliminar término"
          acciones={
            <>
              <Boton variante="fantasma" autoFocus onClick={() => setABorrar(null)}>
                Cancelar
              </Boton>
              <Boton variante="peligro" onClick={() => void borrar()}>
                Eliminar
              </Boton>
            </>
          }
        >
          <p>
            Se va a eliminar &laquo;{aBorrar?.termino.nombre}&raquo;. Si algún juego o perfil docente lo usa, no se va a poder eliminar.
          </p>
        </Dialogo>
      </main>
    </>
  );
}
