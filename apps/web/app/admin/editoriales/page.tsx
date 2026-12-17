'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alerta, Boton, Campo, Dialogo, EstadoCarga, EstadoError, GrupoOpciones, Insignia, Tabla, useToast, type ColumnaTabla } from '@/components/ui';
import { SiteNav } from '@/components/site-nav';
import { api, ApiError, type EditorialAdmin, type EditorialAdminInput, PROBLEMA_EDITORIAL_CON_PRODUCTOS } from '@/lib/api';

const FORM_VACIO = {
  nombre: '',
  slug: '',
  descripcion: '',
  logo_url: '',
  email_contacto: '',
  margen_mayorista_pct: '',
  marca_propia: false,
  activa: true,
};
type FormState = typeof FORM_VACIO;

/** Slug sugerido a partir del nombre (minúsculas, sin acentos, guiones). El Administrador puede cambiarlo. */
function sugerirSlug(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** CU-30 (v2) A2 · Editoriales aliadas y marca propia de Acalud. */
export default function AdminEditorialesPage() {
  const router = useRouter();
  const { notificar } = useToast();
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);
  const [lista, setLista] = useState<EditorialAdmin[]>([]);
  const [estado, setEstado] = useState<'cargando' | 'ok' | 'error'>('cargando');
  const [editando, setEditando] = useState<EditorialAdmin | 'nueva' | null>(null);
  const [form, setForm] = useState<FormState>(FORM_VACIO);
  const [slugManual, setSlugManual] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null); // A2: desactivar con títulos publicados
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(() => {
    api
      .listarEditorialesAdmin()
      .then((r) => {
        setLista(r.editoriales);
        setEstado('ok');
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/editoriales');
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
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/login?volver=/admin/editoriales');
        else setEsAdmin(false);
      });
  }, [cargar, router]);

  function abrir(e: EditorialAdmin | 'nueva'): void {
    setError(null);
    setConfirmar(null);
    setEditando(e);
    setSlugManual(e !== 'nueva');
    setForm(
      e === 'nueva'
        ? FORM_VACIO
        : {
            nombre: e.nombre,
            slug: e.slug,
            descripcion: e.descripcion ?? '',
            logo_url: e.logo_url ?? '',
            email_contacto: e.email_contacto ?? '',
            margen_mayorista_pct: e.margen_mayorista_pct === null ? '' : String(e.margen_mayorista_pct),
            marca_propia: e.marca_propia,
            activa: e.activa,
          },
    );
  }

  async function guardar(conConfirmacion: boolean): Promise<void> {
    const datos: EditorialAdminInput = {
      nombre: form.nombre.trim(),
      slug: form.slug.trim(),
      descripcion: form.descripcion.trim(),
      logo_url: form.logo_url.trim() || null,
      email_contacto: form.email_contacto.trim() || null,
      margen_mayorista_pct: form.margen_mayorista_pct.trim() === '' ? null : Number(form.margen_mayorista_pct),
      marca_propia: form.marca_propia,
      activa: form.activa,
      confirmar_con_productos_activos: conConfirmacion,
    };
    if (!datos.nombre || !datos.slug || !datos.descripcion) {
      setError('Completá nombre, slug y descripción.');
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      if (editando === 'nueva') await api.crearEditorialAdmin(datos);
      else if (editando) await api.actualizarEditorialAdmin(editando.id, datos);
      notificar(`Editorial '${datos.nombre}' guardada.`, 'ok');
      setEditando(null);
      cargar();
    } catch (err) {
      if (err instanceof ApiError && err.problema.type === PROBLEMA_EDITORIAL_CON_PRODUCTOS) {
        setConfirmar(err.problema.detail ?? 'La editorial tiene juegos publicados.');
      } else {
        setError(err instanceof ApiError ? (err.problema.detail ?? 'Revisá los datos.') : 'No pudimos conectar.');
      }
    } finally {
      setGuardando(false);
    }
  }

  const columnas: ColumnaTabla<EditorialAdmin>[] = [
    {
      clave: 'nombre',
      encabezado: 'Editorial', ajustar: true,
      render: (e) => (
        <>
          {e.nombre} {e.marca_propia ? <Insignia variante="marca">Marca propia</Insignia> : null}
        </>
      ),
    },
    { clave: 'slug', encabezado: 'Slug web', render: (e) => `/editoriales/${e.slug}` },
    { clave: 'margen', encabezado: 'Margen ref.', alinear: 'derecha', render: (e) => (e.margen_mayorista_pct === null ? '—' : `${e.margen_mayorista_pct}%`) },
    { clave: 'productos', encabezado: 'Juegos activos', alinear: 'derecha', render: (e) => e.productos_activos },
    { clave: 'estado', encabezado: 'Estado', render: (e) => <Insignia variante={e.activa ? 'ok' : 'off'}>{e.activa ? 'Activa' : 'Inactiva'}</Insignia> },
    {
      clave: 'acciones',
      encabezado: 'Acciones',
      render: (e) => (
        <Boton variante="fantasma" onClick={() => abrir(e)}>
          Editar
        </Boton>
      ),
    },
  ];

  return (
    <>
      <SiteNav />
      <main id="contenido" tabIndex={-1} className="contenedor contenedor--gestion" style={{ paddingTop: '2.2rem' }}>
        <p className="eyebrow">Gestión de catálogo</p>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', margin: '0.3rem 0 1rem' }}>Editoriales</h1>
        {esAdmin === false ? <Alerta tipo="aviso">No tenés permisos de administrador para acceder a esta sección.</Alerta> : null}
        {esAdmin ? (
          <>
            <div style={{ marginBottom: '1rem' }}>
              <Boton variante="primario" onClick={() => abrir('nueva')}>
                Nueva Editorial
              </Boton>
            </div>
            {estado === 'cargando' ? <EstadoCarga>Cargando editoriales…</EstadoCarga> : null}
            {estado === 'error' ? <EstadoError titulo="No pudimos cargar las editoriales" /> : null}
            {estado === 'ok' ? (
              lista.length === 0 ? (
                <Alerta tipo="aviso">Todavía no hay editoriales. Empezá por la marca propia de Acalud.</Alerta>
              ) : (
                <Tabla titulo="Editoriales aliadas" columnas={columnas} filas={lista} claveFila={(e) => e.id} />
              )
            ) : null}
          </>
        ) : null}

        <Dialogo abierto={editando !== null} onCerrar={() => setEditando(null)} titulo={editando === 'nueva' ? 'Nueva Editorial' : 'Editar Editorial'}>
          <form
            noValidate
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              void guardar(false);
            }}
          >
            {error ? <Alerta tipo="error">{error}</Alerta> : null}
            <Campo
              id="nombre"
              etiqueta="Nombre *"
              required
              value={form.nombre}
              onChange={(e) => {
                const nombre = e.target.value;
                setForm((f) => ({ ...f, nombre, slug: slugManual ? f.slug : sugerirSlug(nombre) }));
              }}
            />
            <Campo
              id="slug"
              etiqueta="Slug web *"
              required
              spellCheck={false}
              ayuda="Minúsculas, números y guiones. Arma la dirección /editoriales/[slug]."
              value={form.slug}
              onChange={(e) => {
                setSlugManual(true);
                setForm((f) => ({ ...f, slug: e.target.value }));
              }}
            />
            <Campo id="descripcion" etiqueta="Descripción institucional *" required value={form.descripcion} onChange={(e) => setForm((f) => ({ ...f, descripcion: e.target.value }))} />
            <Campo id="logo_url" etiqueta="Logo (URL)" type="url" value={form.logo_url} onChange={(e) => setForm((f) => ({ ...f, logo_url: e.target.value }))} />
            <Campo id="email_contacto" etiqueta="Correo de contacto (interno)" type="email" value={form.email_contacto} onChange={(e) => setForm((f) => ({ ...f, email_contacto: e.target.value }))} />
            <Campo
              id="margen"
              etiqueta="Margen mayorista referencial (%, interno)"
              type="number"
              min={0}
              max={100}
              step="0.01"
              inputMode="decimal"
              value={form.margen_mayorista_pct}
              onChange={(e) => setForm((f) => ({ ...f, margen_mayorista_pct: e.target.value }))}
            />
            <GrupoOpciones
              id="opciones_editorial"
              leyenda="Opciones"
              tipo="checkbox"
              opciones={[
                { valor: 'marca_propia', etiqueta: 'Marca propia de Acalud' },
                { valor: 'activa', etiqueta: 'Activa' },
              ]}
              valores={[...(form.marca_propia ? ['marca_propia'] : []), ...(form.activa ? ['activa'] : [])]}
              onChange={(v) => setForm((f) => ({ ...f, marca_propia: v.includes('marca_propia'), activa: v.includes('activa') }))}
            />
            {confirmar ? (
              <div style={{ marginBottom: '1rem' }}>
                <Alerta tipo="aviso">{confirmar}</Alerta>
                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <Boton variante="peligro" cargando={guardando} onClick={() => void guardar(true)}>
                    Desactivar igual
                  </Boton>
                  <Boton variante="fantasma" onClick={() => setConfirmar(null)}>
                    Cancelar
                  </Boton>
                </div>
              </div>
            ) : (
              <Boton variante="primario" bloque cargando={guardando} type="submit">
                Guardar Editorial
              </Boton>
            )}
          </form>
        </Dialogo>
      </main>
    </>
  );
}
