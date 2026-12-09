'use client';

import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Boton, EstadoCarga, EstadoError, EstadoVacio, IconoCerrar, Interruptor, Paginacion } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { TarjetaJuego } from '@/components/tarjeta-juego';
import { api, type FavoritoResumen, type FiltroCatalogo, type FiltrosCatalogo, type ListadoJuegos, queryCatalogo } from '@/lib/api';
import { ERROR_CATALOGO, erroresFiltro, filtroDesdeUrl, ORDENES, SIN_RESULTADOS } from './formato';

type Multiple = 'nivel' | 'materia' | 'habilidad' | 'editorial';
type Numerico = 'edad' | 'jugadores' | 'duracion_max' | 'precio_min' | 'precio_max';

const GRUPOS: { clave: Multiple; titulo: string; origen: keyof Pick<FiltrosCatalogo, 'niveles' | 'materias' | 'habilidades' | 'editoriales'> }[] = [
  { clave: 'nivel', titulo: 'Nivel educativo', origen: 'niveles' },
  { clave: 'materia', titulo: 'Materia / área', origen: 'materias' },
  { clave: 'habilidad', titulo: 'Habilidades blandas', origen: 'habilidades' },
  { clave: 'editorial', titulo: 'Editorial argentina', origen: 'editoriales' },
];

const NUMERICOS: { clave: Numerico; etiqueta: string; min: number; paso?: number }[] = [
  { clave: 'edad', etiqueta: 'Edad de los chicos (años)', min: 0 },
  { clave: 'jugadores', etiqueta: 'Cantidad de jugadores', min: 1 },
  { clave: 'duracion_max', etiqueta: 'Duración máxima (min)', min: 1 },
  { clave: 'precio_min', etiqueta: 'Precio desde ($)', min: 0, paso: 100 },
  { clave: 'precio_max', etiqueta: 'Precio hasta ($)', min: 0, paso: 100 },
];

const sinPagina = (f: FiltroCatalogo): FiltroCatalogo => ({ ...f, pagina: undefined });

/** CU-07 (v2) · Explorar y Filtrar Catálogo Curado. */
export default function CatalogoPage() {
  const uid = useId();
  // undefined = todavía cargando (se reserva su lugar, V110); null = no se pudieron traer.
  const [maestros, setMaestros] = useState<FiltrosCatalogo | null | undefined>(undefined);
  const [borrador, setBorrador] = useState<FiltroCatalogo>({});
  const [aplicado, setAplicado] = useState<FiltroCatalogo | null>(null);
  const [resultado, setResultado] = useState<ListadoJuegos | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [errores, setErrores] = useState<ReturnType<typeof erroresFiltro>>({});
  const [adaptado, setAdaptado] = useState(false);
  const [favoritos, setFavoritos] = useState<FavoritoResumen[]>([]);
  const panel = useRef<HTMLDetailsElement>(null);

  // Paso 2: filtros de la URL (para volver atrás sin perderlos), catálogos maestros y favoritos.
  useEffect(() => {
    const inicial = filtroDesdeUrl(window.location.search);
    setBorrador(inicial);
    setAplicado(inicial);
    if (panel.current && window.matchMedia('(min-width: 60rem)').matches) panel.current.open = true;
    api.verFiltrosCatalogo().then(setMaestros).catch(() => setMaestros(null));
    api.favoritosSiHaySesion().then(setFavoritos).catch(() => setFavoritos([]));
  }, []);

  const consultar = useCallback((f: FiltroCatalogo) => {
    setEstado('cargando');
    api
      .listarJuegos(f)
      .then((r) => {
        setResultado(r);
        setEstado('ok');
      })
      .catch(() => setEstado('error')); // A7: se conservan los filtros para reintentar
  }, []);

  useEffect(() => {
    if (aplicado === null) return;
    const cola = queryCatalogo(aplicado);
    window.history.replaceState(null, '', cola ? `?${cola}` : window.location.pathname);
    consultar(aplicado);
  }, [aplicado, consultar]);

  function aplicar(f: FiltroCatalogo): void {
    const e = erroresFiltro(f);
    setErrores(e);
    if (Object.keys(e).length > 0) return; // A6: no se consulta con rangos incoherentes
    setAplicado(sinPagina(f));
  }

  function enviar(ev: FormEvent<HTMLFormElement>): void {
    ev.preventDefault();
    aplicar({ ...borrador, q: borrador.q?.trim() || undefined });
  }

  function alternar(clave: Multiple, valor: string, marcado: boolean): void {
    setBorrador((b) => {
      const actual = b[clave] ?? [];
      const nuevo = marcado ? [...actual, valor] : actual.filter((v) => v !== valor);
      return { ...b, [clave]: nuevo.length > 0 ? nuevo : undefined };
    });
  }

  function numero(clave: Numerico, texto: string): void {
    setBorrador((b) => ({ ...b, [clave]: texto === '' ? undefined : Number(texto) }));
  }

  function limpiar(): void {
    setErrores({});
    setAdaptado(false);
    const base: FiltroCatalogo = { orden: aplicado?.orden };
    setBorrador(base);
    setAplicado(base);
  }

  // A2: pre-aplica niveles y materias del perfil; el usuario puede cambiarlos después.
  function adaptarAPerfil(activar: boolean): void {
    setAdaptado(activar);
    if (!maestros?.perfil_docente) return;
    const { niveles, materias } = maestros.perfil_docente;
    const nuevo: FiltroCatalogo = activar
      ? { ...borrador, nivel: niveles.length > 0 ? niveles : borrador.nivel, materia: materias.length > 0 ? materias : borrador.materia }
      : { ...borrador, nivel: undefined, materia: undefined };
    setBorrador(nuevo);
    aplicar(nuevo);
  }

  // Etiquetas removibles por cada filtro activo (A1).
  const nombre = (origen: (typeof GRUPOS)[number]['origen'], id: string) => maestros?.[origen].find((x) => x.id === id)?.nombre ?? 'Filtro';
  const activos: { clave: string; texto: string; quitar: FiltroCatalogo }[] = [];
  if (aplicado) {
    if (aplicado.q) activos.push({ clave: 'q', texto: `“${aplicado.q}”`, quitar: { ...aplicado, q: undefined } });
    for (const g of GRUPOS) {
      for (const v of aplicado[g.clave] ?? []) {
        const resto = (aplicado[g.clave] ?? []).filter((x) => x !== v);
        activos.push({ clave: `${g.clave}-${v}`, texto: nombre(g.origen, v), quitar: { ...aplicado, [g.clave]: resto.length > 0 ? resto : undefined } });
      }
    }
    for (const n of NUMERICOS) {
      const v = aplicado[n.clave];
      if (v !== undefined) activos.push({ clave: n.clave, texto: `${n.etiqueta.replace(/ \(.*\)/, '')}: ${v}`, quitar: { ...aplicado, [n.clave]: undefined } });
    }
    if (aplicado.con_stock) activos.push({ clave: 'stock', texto: 'Solo con stock', quitar: { ...aplicado, con_stock: undefined } });
  }

  function quitar(f: FiltroCatalogo): void {
    setBorrador(f);
    setAplicado(sinPagina(f));
  }

  const total = resultado?.paginacion.total ?? 0;

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor" style={{ paddingTop: '2.5rem' }}>
        <p className="eyebrow">Catálogo</p>
        <h1 style={{ fontSize: 'clamp(1.9rem, 5vw, 2.8rem)', margin: '0.3rem 0 0.2rem' }}>Juegos para el aula</h1>
        <p style={{ color: 'var(--tinta-suave)', maxWidth: '60ch', margin: 0 }}>
          Juegos de mesa de Acalud y de editoriales argentinas, elegidos por su valor pedagógico. Filtrá por nivel, materia y
          habilidades.
        </p>

        {maestros?.perfil_docente ? (
          <div className="catalogo-perfil">
            <Interruptor id={`${uid}-perfil`} etiqueta="Adaptar a mi perfil docente" marcado={adaptado} onCambiar={adaptarAPerfil} />
          </div>
        ) : null}

        <div className="catalogo-layout">
          <form className="catalogo-filtros" onSubmit={enviar} role="search" aria-label="Buscar y filtrar juegos" noValidate>
            <label htmlFor={`${uid}-q`} className="visually-hidden">
              Buscar por título o contenido pedagógico
            </label>
            <input
              id={`${uid}-q`}
              className="catalogo-filtros__buscar"
              type="search"
              placeholder="Buscar por título o tema…"
              maxLength={100}
              value={borrador.q ?? ''}
              onChange={(e) => setBorrador((b) => ({ ...b, q: e.target.value || undefined }))}
            />

            <details ref={panel} className="panel-filtros">
              <summary>Filtros{activos.length > 0 ? ` (${activos.length} activos)` : ''}</summary>
              <div className="panel-filtros__cuerpo">
                {maestros === undefined ? <div className="grupos-chips-reserva" aria-hidden="true" /> : null}
                {GRUPOS.map((g) => {
                  const opciones = maestros?.[g.origen] ?? [];
                  if (opciones.length === 0) return null;
                  return (
                    <fieldset key={g.clave} className="grupo-chips">
                      <legend>{g.titulo}</legend>
                      {opciones.map((o) => (
                        <label key={o.id} className="chip-opcion">
                          <input
                            type="checkbox"
                            checked={(borrador[g.clave] ?? []).includes(o.id)}
                            onChange={(e) => alternar(g.clave, o.id, e.target.checked)}
                          />
                          {o.nombre}
                        </label>
                      ))}
                    </fieldset>
                  );
                })}

                <fieldset className="grupo-numeros">
                  <legend>Criterios lúdicos y precio</legend>
                  {NUMERICOS.map((n) => {
                    const error = errores[n.clave as keyof typeof errores];
                    return (
                      <div key={n.clave} className="campo">
                        <label htmlFor={`${uid}-${n.clave}`}>{n.etiqueta}</label>
                        <input
                          id={`${uid}-${n.clave}`}
                          type="number"
                          inputMode="numeric"
                          min={n.min}
                          step={n.paso ?? 1}
                          value={borrador[n.clave] ?? ''}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `${uid}-${n.clave}-error` : undefined}
                          onChange={(e) => numero(n.clave, e.target.value)}
                        />
                        {error ? (
                          <p id={`${uid}-${n.clave}-error`} className="campo__error" role="alert">
                            {error}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                  <label className="chip-opcion">
                    <input
                      type="checkbox"
                      checked={borrador.con_stock === true}
                      onChange={(e) => setBorrador((b) => ({ ...b, con_stock: e.target.checked || undefined }))}
                    />
                    Solo con stock disponible
                  </label>
                </fieldset>
              </div>
            </details>

            <div className="catalogo-filtros__acciones">
              <button className="boton boton--primario" type="submit">
                Aplicar Filtros
              </button>
              {activos.length > 0 ? (
                <button className="boton boton--fantasma" type="button" onClick={limpiar}>
                  Limpiar todos los filtros
                </button>
              ) : null}
            </div>
          </form>

          <section className="catalogo-resultados" aria-labelledby={`${uid}-resultados`}>
            <div className="catalogo-barra">
              <h2 id={`${uid}-resultados`} className="visually-hidden">
                Resultados
              </h2>
              <p className="catalogo-barra__total" role="status">
                {estado === 'ok' ? (total === 1 ? '1 juego encontrado' : `${total} juegos encontrados`) : ''}
              </p>
              <label className="catalogo-barra__orden">
                Ordenar por{' '}
                <select
                  value={aplicado?.orden ?? 'relevancia'}
                  onChange={(e) => {
                    const orden = e.target.value as FiltroCatalogo['orden'];
                    setBorrador((b) => ({ ...b, orden }));
                    setAplicado((a) => sinPagina({ ...(a ?? {}), orden }));
                  }}
                >
                  {ORDENES.map((o) => (
                    <option key={o.valor} value={o.valor}>
                      {o.etiqueta}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {activos.length > 0 ? (
              <ul className="filtros-activos" aria-label="Filtros activos">
                {activos.map((a) => (
                  <li key={a.clave}>
                    <button type="button" className="filtro-activo" onClick={() => quitar(a.quitar)} aria-label={`Quitar filtro ${a.texto}`}>
                      {a.texto} <IconoCerrar size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {estado === 'cargando' ? <EstadoCarga>Cargando juegos…</EstadoCarga> : null}
            {estado === 'error' ? (
              <EstadoError
                titulo={ERROR_CATALOGO}
                accion={
                  <Boton variante="primario" onClick={() => aplicado && consultar(aplicado)}>
                    Reintentar
                  </Boton>
                }
              />
            ) : null}
            {estado === 'ok' && resultado?.datos.length === 0 ? (
              <EstadoVacio
                titulo={SIN_RESULTADOS}
                accion={
                  activos.length > 0 ? (
                    <Boton variante="fantasma" onClick={limpiar}>
                      Limpiar todos los filtros
                    </Boton>
                  ) : undefined
                }
              />
            ) : null}

            {estado === 'ok' && resultado && resultado.datos.length > 0 ? (
              <>
                <ul className="catalogo-grid catalogo-grid--lista">
                  {resultado.datos.map((j) => (
                    <li key={j.id}>
                      <TarjetaJuego
                        juego={j}
                        nivelTitulo="h3"
                        favoritoId={favoritos.find((f) => f.tipo === 'product' && f.item_id === j.id)?.id ?? null}
                        onFavorito={(id) =>
                          setFavoritos((actual) => {
                            const resto = actual.filter((f) => !(f.tipo === 'product' && f.item_id === j.id));
                            return id === null ? resto : [...resto, { id, tipo: 'product', item_id: j.id, titulo: j.nombre, creado_en: '' }];
                          })
                        }
                      />
                    </li>
                  ))}
                </ul>
                <Paginacion
                  pagina={resultado.paginacion.pagina}
                  tamanio={resultado.paginacion.tamanio}
                  total={resultado.paginacion.total}
                  onCambiar={(pagina) => {
                    setAplicado((a) => ({ ...(a ?? {}), pagina }));
                    document.getElementById(`${uid}-resultados`)?.scrollIntoView({ block: 'start' });
                  }}
                />
              </>
            ) : null}
          </section>
        </div>
      </main>
    </>
  );
}
