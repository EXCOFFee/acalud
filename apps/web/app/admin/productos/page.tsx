'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alerta,
  Boton,
  Campo,
  Dialogo,
  EstadoCarga,
  EstadoError,
  GrupoOpciones,
  Insignia,
  Paginacion,
  Selector,
  SubirArchivo,
  Tabla,
  useToast,
  type ColumnaTabla,
} from '@/components/ui';
import { precioARS, SiteNav } from '@/components/site-nav';
import {
  api,
  ApiError,
  type EditorialAdmin,
  type NivelTaxonomia,
  type PaginaProductosAdmin,
  type ProductoAdminInput,
  type ProductoAdminResumen,
  type TerminoTaxonomia,
} from '@/lib/api';

const TAMANIO_PAGINA = 20;

const FORM_VACIO = {
  editorial_id: '',
  sku: '',
  titulo: '',
  descripcion: '',
  imagen_url: '',
  resumen_pedagogico: '',
  notas_continuidad: '',
  tutorial_url: '',
  niveles: [] as string[],
  materias: [] as string[],
  habilidades: [] as string[],
  edad_minima: '',
  edad_maxima: '',
  jugadores_min: '',
  jugadores_max: '',
  duracion_minutos: '',
  peso_gramos: '',
  largo_cm: '',
  ancho_cm: '',
  alto_cm: '',
  precio: '',
  umbral_mayorista: '',
  descuento_mayorista_porcentaje: '',
  activo: true,
};
type FormState = typeof FORM_VACIO;
type CampoTexto = Exclude<keyof FormState, 'niveles' | 'materias' | 'habilidades' | 'activo'>;

const num = (v: string): number | null => (v.trim() === '' ? null : Number(v));
const texto = (v: string): string | null => (v.trim() === '' ? null : v.trim());
const aTexto = (v: number | string | null | undefined): string => (v === null || v === undefined ? '' : String(v));

/** CU-30 (v2) · Gestión de Catálogo — solapa Juegos Físicos. */
export default function AdminProductosPage() {
  const router = useRouter();
  const { notificar } = useToast();
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);
  const [editoriales, setEditoriales] = useState<EditorialAdmin[]>([]);
  const [niveles, setNiveles] = useState<NivelTaxonomia[]>([]);
  const [materias, setMaterias] = useState<TerminoTaxonomia[]>([]);
  const [habilidades, setHabilidades] = useState<TerminoTaxonomia[]>([]);

  const [filtro, setFiltro] = useState({ q: '', editorial_id: '', nivel_id: '', estado: '' });
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState<PaginaProductosAdmin | null>(null);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');

  const [productoId, setProductoId] = useState<string | 'nuevo' | null>(null);
  const [form, setForm] = useState<FormState>(FORM_VACIO);
  const [stockActual, setStockActual] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aDesactivar, setADesactivar] = useState<ProductoAdminResumen | null>(null);

  const cargar = useCallback((): void => {
    setEstado('cargando');
    api
      .listarProductosAdmin({
        q: filtro.q.trim() || undefined,
        editorial_id: filtro.editorial_id || undefined,
        nivel_id: filtro.nivel_id || undefined,
        estado: (filtro.estado || undefined) as 'activo' | 'inactivo' | undefined,
        pagina,
        tamanio: TAMANIO_PAGINA,
      })
      .then((r) => {
        setResultado(r);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/productos');
        else setEstado('error');
      });
  }, [filtro, pagina, router]);

  useEffect(() => {
    api
      .me()
      .then((p) => {
        setEsAdmin(p.es_admin);
        if (!p.es_admin) return;
        void api.listarEditorialesAdmin().then((r) => setEditoriales(r.editoriales));
        void api.verTaxonomiaAdmin().then((t) => {
          setNiveles(t.niveles);
          setMaterias(t.materias);
          setHabilidades(t.habilidades);
        });
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/productos');
        else setEsAdmin(false);
      });
  }, [router]);

  useEffect(() => {
    if (esAdmin) cargar();
  }, [esAdmin, cargar]);

  async function abrir(id: string | 'nuevo'): Promise<void> {
    setFormError(null);
    setProductoId(id);
    if (id === 'nuevo') {
      setForm(FORM_VACIO);
      setStockActual(0);
      return;
    }
    try {
      const p = await api.verProductoAdmin(id);
      setStockActual(p.stock);
      setForm({
        editorial_id: p.editorial_id ?? '',
        sku: p.sku ?? '',
        titulo: p.titulo ?? '',
        descripcion: p.descripcion ?? '',
        imagen_url: p.imagen_url ?? '',
        resumen_pedagogico: p.resumen_pedagogico ?? '',
        notas_continuidad: p.notas_continuidad ?? '',
        tutorial_url: p.tutorial_url ?? '',
        niveles: p.niveles,
        materias: p.materias,
        habilidades: p.habilidades,
        edad_minima: aTexto(p.edad_minima),
        edad_maxima: aTexto(p.edad_maxima),
        jugadores_min: aTexto(p.jugadores_min),
        jugadores_max: aTexto(p.jugadores_max),
        duracion_minutos: aTexto(p.duracion_minutos),
        peso_gramos: aTexto(p.peso_gramos),
        largo_cm: aTexto(p.largo_cm),
        ancho_cm: aTexto(p.ancho_cm),
        alto_cm: aTexto(p.alto_cm),
        precio: aTexto(p.precio),
        umbral_mayorista: aTexto(p.umbral_mayorista),
        descuento_mayorista_porcentaje: aTexto(p.descuento_mayorista_porcentaje),
        activo: p.activo,
      });
    } catch {
      setProductoId(null);
      notificar('No pudimos abrir el juego.', 'error');
    }
  }

  function validarEnPantalla(): string | null {
    // CU-30 paso 7: obligatorios, rangos y par de descuento por volumen.
    const obligatorios: [CampoTexto, string][] = [
      ['editorial_id', 'la editorial'],
      ['sku', 'el SKU'],
      ['titulo', 'el título'],
      ['descripcion', 'la descripción'],
      ['resumen_pedagogico', 'el resumen pedagógico'],
      ['edad_minima', 'la edad mínima'],
      ['jugadores_min', 'los jugadores mínimos'],
      ['jugadores_max', 'los jugadores máximos'],
      ['duracion_minutos', 'la duración'],
      ['peso_gramos', 'el peso'],
      ['precio', 'el precio'],
    ];
    const falta = obligatorios.find(([c]) => form[c].trim() === '');
    if (falta) return `Completá ${falta[1]}.`;
    if (form.niveles.length === 0) return 'Elegí al menos un nivel educativo.';
    if (form.habilidades.length === 0) return 'Elegí al menos una habilidad blanda.';
    if ((form.umbral_mayorista.trim() === '') !== (form.descuento_mayorista_porcentaje.trim() === '')) {
      return 'Para el descuento por volumen completá la cantidad mínima y el porcentaje, o dejá ambos vacíos.';
    }
    return null;
  }

  async function guardar(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const error = validarEnPantalla();
    if (error) {
      setFormError(error);
      return;
    }
    const datos: ProductoAdminInput = {
      editorial_id: form.editorial_id,
      sku: form.sku.trim(),
      titulo: form.titulo.trim(),
      descripcion: form.descripcion.trim(),
      imagen_url: texto(form.imagen_url),
      resumen_pedagogico: form.resumen_pedagogico.trim(),
      notas_continuidad: texto(form.notas_continuidad),
      tutorial_url: texto(form.tutorial_url),
      niveles: form.niveles,
      materias: form.materias,
      habilidades: form.habilidades,
      edad_minima: Number(form.edad_minima),
      edad_maxima: num(form.edad_maxima),
      jugadores_min: Number(form.jugadores_min),
      jugadores_max: Number(form.jugadores_max),
      duracion_minutos: Number(form.duracion_minutos),
      peso_gramos: Number(form.peso_gramos),
      largo_cm: num(form.largo_cm),
      ancho_cm: num(form.ancho_cm),
      alto_cm: num(form.alto_cm),
      precio: Number(form.precio),
      umbral_mayorista: num(form.umbral_mayorista),
      descuento_mayorista_porcentaje: num(form.descuento_mayorista_porcentaje),
      activo: form.activo,
    };
    setGuardando(true);
    setFormError(null);
    try {
      if (productoId === 'nuevo') await api.crearProductoAdmin(datos);
      else if (productoId) await api.actualizarProductoAdmin(productoId, datos);
      // Paso 10, texto del CU.
      notificar(`Juego '${datos.titulo}' guardado correctamente en el catálogo.`, 'ok');
      setProductoId(null);
      cargar();
    } catch (err) {
      setFormError(err instanceof ApiError ? (err.problema.detail ?? 'Revisá los datos del formulario.') : 'No pudimos conectar.');
    } finally {
      setGuardando(false);
    }
  }

  async function cambiarEstado(p: ProductoAdminResumen, activo: boolean): Promise<void> {
    try {
      if (activo) await api.reactivarProductoAdmin(p.id);
      else await api.desactivarProductoAdmin(p.id);
      notificar(activo ? `'${p.titulo}' vuelve a estar activo.` : `'${p.titulo}' quedó desactivado.`, 'ok');
      cargar();
    } catch {
      notificar('No pudimos cambiar el estado del juego.', 'error');
    }
  }

  const set =
    (campo: CampoTexto) =>
    (e: { target: { value: string } }): void =>
      setForm((f) => ({ ...f, [campo]: e.target.value }));

  const columnas: ColumnaTabla<ProductoAdminResumen>[] = [
    { clave: 'sku', encabezado: 'SKU', render: (p) => p.sku ?? <span style={{ color: 'var(--tinta-suave)' }}>Sin SKU</span> },
    { clave: 'titulo', encabezado: 'Título', ajustar: true, render: (p) => p.titulo },
    { clave: 'editorial', encabezado: 'Editorial', ajustar: true, render: (p) => p.editorial_nombre ?? <span style={{ color: 'var(--tinta-suave)' }}>Sin editorial</span> },
    { clave: 'precio', encabezado: 'Precio minorista', alinear: 'derecha', render: (p) => precioARS(p.precio) },
    { clave: 'stock', encabezado: 'Stock B2C', alinear: 'derecha', render: (p) => p.stock },
    {
      clave: 'descuento',
      encabezado: 'Descuento por volumen',
      render: (p) => (p.umbral_mayorista ? `${p.descuento_mayorista_porcentaje}% desde ${p.umbral_mayorista} u.` : 'Sin descuento'),
    },
    { clave: 'estado', encabezado: 'Estado', render: (p) => <Insignia variante={p.activo ? 'ok' : 'off'}>{p.activo ? 'Activo' : 'Inactivo'}</Insignia> },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (p) => (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <Boton variante="fantasma" onClick={() => void abrir(p.id)}>
            Editar
          </Boton>
          {p.activo ? (
            <Boton variante="peligro" onClick={() => setADesactivar(p)}>
              Desactivar
            </Boton>
          ) : (
            <Boton variante="fantasma" onClick={() => void cambiarEstado(p, true)}>
              Activar
            </Boton>
          )}
        </div>
      ),
    },
  ];

  const opciones = (lista: { id: string; nombre: string }[]) => lista.map((t) => ({ valor: t.id, etiqueta: t.nombre }));

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Gestión de catálogo</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Juegos físicos</h1>

        {esAdmin === false ? <Alerta tipo="aviso">No tenés permisos de administrador para acceder a esta sección.</Alerta> : null}

        {esAdmin ? (
          <>
            <search>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setPagina(1);
                  cargar();
                }}
                style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', alignItems: 'flex-end' }}
              >
                <div style={{ flex: '1 1 14rem' }}>
                  <Campo id="q" etiqueta="Buscar por título o SKU" type="search" value={filtro.q} onChange={(e) => setFiltro((f) => ({ ...f, q: e.target.value }))} />
                </div>
                <div style={{ flex: '0 1 12rem' }}>
                  <Selector id="f_editorial" etiqueta="Editorial" value={filtro.editorial_id} onChange={(e) => setFiltro((f) => ({ ...f, editorial_id: e.target.value }))}>
                    <option value="">Todas</option>
                    {editoriales.map((ed) => (
                      <option key={ed.id} value={ed.id}>
                        {ed.nombre}
                      </option>
                    ))}
                  </Selector>
                </div>
                <div style={{ flex: '0 1 10rem' }}>
                  <Selector id="f_nivel" etiqueta="Nivel" value={filtro.nivel_id} onChange={(e) => setFiltro((f) => ({ ...f, nivel_id: e.target.value }))}>
                    <option value="">Todos</option>
                    {niveles.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.nombre}
                      </option>
                    ))}
                  </Selector>
                </div>
                <div style={{ flex: '0 1 9rem' }}>
                  <Selector id="f_estado" etiqueta="Estado" value={filtro.estado} onChange={(e) => setFiltro((f) => ({ ...f, estado: e.target.value }))}>
                    <option value="">Todos</option>
                    <option value="activo">Activo</option>
                    <option value="inactivo">Inactivo</option>
                  </Selector>
                </div>
                <div style={{ marginBottom: '1rem', display: 'flex', gap: '0.6rem' }}>
                  <Boton variante="fantasma" type="submit">
                    Aplicar
                  </Boton>
                  <Boton variante="primario" type="button" onClick={() => void abrir('nuevo')}>
                    Nuevo Juego
                  </Boton>
                </div>
              </form>
            </search>

            {estado === 'cargando' ? <EstadoCarga>Cargando juegos…</EstadoCarga> : null}
            {estado === 'error' ? <EstadoError titulo="No pudimos cargar el catálogo" /> : null}
            {estado === 'ok' && resultado ? (
              resultado.datos.length === 0 ? (
                <Alerta tipo="aviso">No hay juegos que coincidan con los filtros.</Alerta>
              ) : (
                <>
                  <Tabla titulo="Juegos del catálogo" columnas={columnas} filas={resultado.datos} claveFila={(p) => p.id} />
                  <Paginacion pagina={pagina} tamanio={TAMANIO_PAGINA} total={resultado.paginacion.total} onCambiar={setPagina} />
                </>
              )
            ) : null}
          </>
        ) : null}

        <Dialogo abierto={productoId !== null} onCerrar={() => setProductoId(null)} titulo={productoId === 'nuevo' ? 'Nuevo Juego' : 'Editar Juego'} ancho="ancho">
          <form onSubmit={(e) => void guardar(e)} noValidate>
            {formError ? <Alerta tipo="error">{formError}</Alerta> : null}

            <h2 className="dialogo__seccion">Identificación y editorial</h2>
            <Selector id="editorial_id" etiqueta="Editorial *" required value={form.editorial_id} onChange={set('editorial_id')}>
              <option value="">Elegí una editorial</option>
              {editoriales
                .filter((ed) => ed.activa || ed.id === form.editorial_id)
                .map((ed) => (
                  <option key={ed.id} value={ed.id}>
                    {ed.nombre}
                    {ed.marca_propia ? ' (marca propia)' : ''}
                  </option>
                ))}
            </Selector>
            <Campo id="sku" etiqueta="SKU *" required autoComplete="off" spellCheck={false} value={form.sku} onChange={set('sku')} />
            <Campo id="titulo" etiqueta="Título *" required value={form.titulo} onChange={set('titulo')} />
            <Campo id="descripcion" etiqueta="Descripción general *" required value={form.descripcion} onChange={set('descripcion')} />
            <SubirArchivo
              etiqueta="Imagen principal (opcional)"
              aceptar="image/png,image/jpeg,image/webp"
              tamanioMaximoMB={5}
              tipoPreview="imagen"
              valor={form.imagen_url}
              onCambiar={(valor) => setForm((f) => ({ ...f, imagen_url: valor }))}
              onSubir={(archivo) => api.subirImagenProducto(archivo).then((r) => r.imagen_url)}
            />

            <h2 className="dialogo__seccion">Curaduría pedagógica</h2>
            <Campo id="resumen_pedagogico" etiqueta="Resumen pedagógico *" required value={form.resumen_pedagogico} onChange={set('resumen_pedagogico')} />
            <Campo id="notas_continuidad" etiqueta="Notas para el Plan de Continuidad Pedagógica (opcional)" value={form.notas_continuidad} onChange={set('notas_continuidad')} />
            <Campo id="tutorial_url" etiqueta="Enlace a video tutorial (opcional)" type="url" value={form.tutorial_url} onChange={set('tutorial_url')} />
            <GrupoOpciones id="niveles" leyenda="Niveles educativos" tipo="checkbox" requerido opciones={opciones(niveles)} valores={form.niveles} onChange={(v) => setForm((f) => ({ ...f, niveles: v }))} />
            <GrupoOpciones id="materias" leyenda="Materias / Áreas (opcional)" tipo="checkbox" opciones={opciones(materias)} valores={form.materias} onChange={(v) => setForm((f) => ({ ...f, materias: v }))} />
            <GrupoOpciones id="habilidades" leyenda="Habilidades blandas" tipo="checkbox" requerido opciones={opciones(habilidades)} valores={form.habilidades} onChange={(v) => setForm((f) => ({ ...f, habilidades: v }))} />

            <h2 className="dialogo__seccion">Ficha técnica y logística</h2>
            <div className="grilla-campos">
              <Campo id="edad_minima" etiqueta="Edad mínima *" type="number" min={3} inputMode="numeric" value={form.edad_minima} onChange={set('edad_minima')} />
              <Campo id="edad_maxima" etiqueta="Edad máxima" type="number" min={3} inputMode="numeric" value={form.edad_maxima} onChange={set('edad_maxima')} />
              <Campo id="jugadores_min" etiqueta="Jugadores mínimo *" type="number" min={1} inputMode="numeric" value={form.jugadores_min} onChange={set('jugadores_min')} />
              <Campo id="jugadores_max" etiqueta="Jugadores máximo *" type="number" min={1} inputMode="numeric" value={form.jugadores_max} onChange={set('jugadores_max')} />
              <Campo id="duracion_minutos" etiqueta="Duración (minutos) *" type="number" min={1} inputMode="numeric" value={form.duracion_minutos} onChange={set('duracion_minutos')} />
              <Campo id="peso_gramos" etiqueta="Peso (gramos) *" type="number" min={1} inputMode="numeric" value={form.peso_gramos} onChange={set('peso_gramos')} />
              <Campo id="largo_cm" etiqueta="Largo (cm)" type="number" min={1} inputMode="numeric" value={form.largo_cm} onChange={set('largo_cm')} />
              <Campo id="ancho_cm" etiqueta="Ancho (cm)" type="number" min={1} inputMode="numeric" value={form.ancho_cm} onChange={set('ancho_cm')} />
              <Campo id="alto_cm" etiqueta="Alto (cm)" type="number" min={1} inputMode="numeric" value={form.alto_cm} onChange={set('alto_cm')} />
            </div>

            <h2 className="dialogo__seccion">Precio y descuento por volumen</h2>
            <div className="grilla-campos">
              <Campo id="precio" etiqueta="Precio minorista *" type="number" min={0} step="0.01" inputMode="decimal" value={form.precio} onChange={set('precio')} />
              <Campo id="umbral_mayorista" etiqueta="Cantidad mínima (desde 2)" type="number" min={2} inputMode="numeric" value={form.umbral_mayorista} onChange={set('umbral_mayorista')} />
              <Campo id="descuento_mayorista_porcentaje" etiqueta="Descuento (%)" type="number" min={0.01} max={100} step="0.01" inputMode="decimal" value={form.descuento_mayorista_porcentaje} onChange={set('descuento_mayorista_porcentaje')} />
            </div>
            <p className="campo__ayuda" style={{ marginTop: '-0.4rem' }}>
              Stock B2C actual: <strong>{stockActual}</strong>. El stock no se edita acá: se carga con los lotes de compra.
            </p>

            <GrupoOpciones
              id="activo"
              leyenda="Estado"
              tipo="radio"
              opciones={[
                { valor: 'si', etiqueta: 'Activo en catálogo' },
                { valor: 'no', etiqueta: 'Inactivo' },
              ]}
              valores={[form.activo ? 'si' : 'no']}
              onChange={(v) => setForm((f) => ({ ...f, activo: v[0] === 'si' }))}
            />

            <Boton variante="primario" bloque cargando={guardando} type="submit">
              Guardar Juego
            </Boton>
          </form>
        </Dialogo>

        <Dialogo
          abierto={aDesactivar !== null}
          onCerrar={() => setADesactivar(null)}
          titulo="Desactivar juego"
          acciones={
            <>
              <Boton variante="fantasma" autoFocus onClick={() => setADesactivar(null)}>
                Cancelar
              </Boton>
              <Boton
                variante="peligro"
                onClick={() => {
                  const p = aDesactivar;
                  setADesactivar(null);
                  if (p) void cambiarEstado(p, false);
                }}
              >
                Desactivar
              </Boton>
            </>
          }
        >
          <p>
            &laquo;{aDesactivar?.titulo}&raquo; dejará de mostrarse para nuevas compras y cotizaciones. Los pedidos, ejemplares en
            comodato, sesiones y reseñas existentes no se modifican.
          </p>
        </Dialogo>
      </main>
    </>
  );
}
