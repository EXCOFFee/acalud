'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, EstadoCarga, EstadoError, Insignia, Paginacion, Selector, Tabla, type ColumnaTabla } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type ContadoresResenas, type EditorialAdmin, type EstadoModeracion, type FuenteVerificacion, type ResenaAdminFila } from '@/lib/api';
import { fechaHora } from '@/lib/cotizaciones';
import { ESTADOS_RESENA, ETIQUETA_REVISION_MENORES, FUENTES } from './estados';
import { FichaResena } from './ficha';

const TAMANIO = 20;
const VACIO = { producto: '', estado: '', fuente: '', editorial: '', aval: '' };
type Filtro = typeof VACIO;

/** Paso 3: contadores rápidos; cada uno aplica su filtro. */
const ATAJOS: { clave: keyof ContadoresResenas; etiqueta: string; filtro: Partial<Filtro> }[] = [
  { clave: 'revision_menores', etiqueta: 'Ocultas por datos de menores', filtro: { estado: 'hidden' } },
  { clave: 'reportadas', etiqueta: 'Pendientes de revisión', filtro: { estado: 'flagged' } },
  { clave: 'publicadas', etiqueta: 'Publicadas', filtro: { estado: 'published' } },
  { clave: 'ocultas', etiqueta: 'Ocultas', filtro: { estado: 'hidden' } },
  { clave: 'con_aval', etiqueta: 'Con Aval Institucional', filtro: { aval: 'true' } },
];
const igual = (a: Filtro, b: Filtro): boolean => (Object.keys(a) as (keyof Filtro)[]).every((k) => a[k] === b[k]);

/** CU-35 (v2) · Moderación de Reseñas Pedagógicas (Backoffice, Módulo C). */
export default function AdminResenasPage() {
  const router = useRouter();
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);
  const [editoriales, setEditoriales] = useState<EditorialAdmin[]>([]);
  const [filtro, setFiltro] = useState<Filtro>(VACIO);
  const [aplicado, setAplicado] = useState<Filtro>(VACIO);
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ contadores: ContadoresResenas; datos: ResenaAdminFila[]; total: number; atajos: string[] } | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [abierta, setAbierta] = useState<string | null>(null);

  useEffect(() => {
    api
      .me()
      .then((p) => setEsAdmin(p.es_admin))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/resenas');
        else setEsAdmin(false);
      });
  }, [router]);

  useEffect(() => {
    if (esAdmin)
      api
        .listarEditorialesAdmin()
        .then((r) => setEditoriales(r.editoriales))
        .catch(() => setEditoriales([])); // el filtro por editorial es opcional: si falla, se omite
  }, [esAdmin]);

  const cargar = useCallback((): void => {
    setEstado('cargando');
    api
      .listarResenasAdmin({
        producto: aplicado.producto.trim() || undefined,
        estado: (aplicado.estado || undefined) as EstadoModeracion | undefined,
        fuente: (aplicado.fuente || undefined) as FuenteVerificacion | undefined,
        editorial_id: aplicado.editorial || undefined,
        aval: (aplicado.aval || undefined) as 'true' | 'false' | undefined,
        pagina,
        tamanio: TAMANIO,
      })
      .then((r) => {
        setRes({ contadores: r.contadores, datos: r.datos, total: r.paginacion.total, atajos: r.atajos_motivo });
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/resenas');
        else setEstado('error');
      });
  }, [aplicado, pagina, router]);

  useEffect(() => {
    if (esAdmin) cargar();
  }, [esAdmin, cargar]);

  const aplicar = (f: Filtro): void => {
    setFiltro(f);
    setPagina(1);
    setAplicado(f);
  };
  const hayFiltros = !igual(aplicado, VACIO);

  const columnas: ColumnaTabla<ResenaAdminFila>[] = [
    { clave: 'numero', encabezado: 'N.º', alinear: 'derecha', render: (r) => `#${r.numero}` },
    { clave: 'fecha', encabezado: 'Fecha', ajustar: true, render: (r) => fechaHora(r.fecha) },
    {
      clave: 'juego',
      encabezado: 'Juego', ajustar: true,
      render: (r) => (
        <>
          {r.juego}
          <span className="campo__ayuda" style={{ display: 'block' }}>
            {r.editorial ?? 'Sin editorial'}
          </span>
        </>
      ),
    },
    {
      clave: 'autor',
      encabezado: 'Autor y verificación', ajustar: true,
      render: (r) => (
        <>
          {r.autor}
          <span className="campo__ayuda" style={{ display: 'block' }}>
            {FUENTES[r.fuente]}
          </span>
        </>
      ),
    },
    { clave: 'nivel', encabezado: 'Nivel aplicado', render: (r) => r.nivel },
    { clave: 'calificacion', encabezado: 'Calificación', alinear: 'derecha', render: (r) => `${r.calificacion} de 5` },
    { clave: 'extracto', encabezado: 'Comentario', ajustar: true, render: (r) => <span style={{ display: 'block', maxWidth: '22rem', overflowWrap: 'anywhere' }}>{r.extracto}</span> },
    {
      clave: 'estado',
      encabezado: 'Estado',
      render: (r) => (
        <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '0.3rem' }}>
          <Insignia variante={ESTADOS_RESENA[r.estado].variante}>{ESTADOS_RESENA[r.estado].etiqueta}</Insignia>
          {r.revision_pendiente ? <Insignia variante="marca">{ETIQUETA_REVISION_MENORES}</Insignia> : null}
          {r.aval ? <Insignia variante="marca">Aval Institucional</Insignia> : null}
        </span>
      ),
    },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (r) => (
        <Boton variante="fantasma" aria-label={`Revisar la reseña #${r.numero}`} onClick={() => setAbierta(r.id)}>
          Revisar
        </Boton>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Backoffice · Comunidad</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Moderación de Reseñas Pedagógicas</h1>
        {esAdmin === null ? <EstadoCarga>Verificando permisos…</EstadoCarga> : null}
        {esAdmin === false ? <Alerta tipo="aviso">No tenés permisos de administrador para acceder a esta sección.</Alerta> : null}

        {esAdmin ? (
          <>
            {res ? (
              <nav aria-label="Atajos por estado" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.2rem' }}>
                {ATAJOS.map((a) => {
                  const f = { ...VACIO, ...a.filtro };
                  const activo = igual(aplicado, f);
                  return (
                    <Boton key={a.clave} variante={activo ? 'primario' : 'fantasma'} aria-pressed={activo} onClick={() => aplicar(f)}>
                      {a.etiqueta} <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{res.contadores[a.clave]}</span>
                    </Boton>
                  );
                })}
              </nav>
            ) : null}

            <search>
              <form
                aria-label="Filtrar reseñas"
                onSubmit={(e) => {
                  e.preventDefault();
                  aplicar({ ...filtro });
                }}
                style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'flex-end' }}
              >
                <div style={{ flex: '1 1 14rem' }}>
                  <Campo id="res_producto" name="producto" etiqueta="Juego" type="search" autoComplete="off" maxLength={120} value={filtro.producto} onChange={(e) => setFiltro((f) => ({ ...f, producto: e.target.value }))} />
                </div>
                <div style={{ flex: '0 1 11rem' }}>
                  <Selector id="res_estado" name="estado" etiqueta="Estado" value={filtro.estado} onChange={(e) => setFiltro((f) => ({ ...f, estado: e.target.value }))}>
                    <option value="">Todos</option>
                    {Object.entries(ESTADOS_RESENA).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.etiqueta}
                      </option>
                    ))}
                  </Selector>
                </div>
                <div style={{ flex: '0 1 13rem' }}>
                  <Selector id="res_fuente" name="fuente" etiqueta="Fuente de verificación" value={filtro.fuente} onChange={(e) => setFiltro((f) => ({ ...f, fuente: e.target.value }))}>
                    <option value="">Todas</option>
                    {Object.entries(FUENTES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </Selector>
                </div>
                {editoriales.length > 0 ? (
                  <div style={{ flex: '0 1 12rem' }}>
                    <Selector id="res_editorial" name="editorial" etiqueta="Editorial" value={filtro.editorial} onChange={(e) => setFiltro((f) => ({ ...f, editorial: e.target.value }))}>
                      <option value="">Todas</option>
                      {editoriales.map((ed) => (
                        <option key={ed.id} value={ed.id}>
                          {ed.nombre}
                        </option>
                      ))}
                    </Selector>
                  </div>
                ) : null}
                <div style={{ flex: '0 1 11rem' }}>
                  <Selector id="res_aval" name="aval" etiqueta="Aval institucional" value={filtro.aval} onChange={(e) => setFiltro((f) => ({ ...f, aval: e.target.value }))}>
                    <option value="">Indistinto</option>
                    <option value="true">Con aval</option>
                    <option value="false">Sin aval</option>
                  </Selector>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
                  <Boton variante="primario" type="submit">
                    Aplicar
                  </Boton>
                  {hayFiltros ? (
                    <Boton variante="fantasma" type="button" onClick={() => aplicar(VACIO)}>
                      Limpiar filtros
                    </Boton>
                  ) : null}
                </div>
              </form>
            </search>

            {estado === 'cargando' ? <EstadoCarga>Cargando reseñas…</EstadoCarga> : null}
            {estado === 'error' ? <EstadoError titulo="No pudimos cargar las reseñas" /> : null}
            {estado === 'ok' && res ? (
              res.datos.length === 0 ? (
                // A2: estado informativo; permite cambiar de filtro o ver todas las publicadas.
                <div className="tarjeta" role="status">
                  <p style={{ marginTop: 0 }}>No hay reseñas pendientes de moderación.</p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    {hayFiltros ? (
                      <Boton variante="fantasma" onClick={() => aplicar(VACIO)}>
                        Limpiar filtros
                      </Boton>
                    ) : null}
                    {!igual(aplicado, { ...VACIO, estado: 'published' }) ? (
                      <Boton variante="fantasma" onClick={() => aplicar({ ...VACIO, estado: 'published' })}>
                        Ver todas las publicadas
                      </Boton>
                    ) : null}
                  </div>
                </div>
              ) : (
                <>
                  <Tabla titulo="Reseñas, las pendientes de revisión primero" columnas={columnas} filas={res.datos} claveFila={(r) => r.id} />
                  <Paginacion pagina={pagina} tamanio={TAMANIO} total={res.total} onCambiar={setPagina} />
                </>
              )
            ) : null}

            {abierta ? <FichaResena key={abierta} id={abierta} atajos={res?.atajos ?? []} onCerrar={() => setAbierta(null)} onCambio={cargar} /> : null}
          </>
        ) : null}
      </main>
    </>
  );
}
